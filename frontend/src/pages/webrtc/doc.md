# WebRTC 1v1 视频通话

## 1. WebRTC 在生产中要解决什么

- **浏览器之间直接传音视频**，不走服务器中转（生产中通常 P2P + TURN 兜底）
- **低延迟**：UDP 优先 + 拥塞控制，做到 < 200ms
- **NAT 穿透**：现实里两个客户端通常不在同一公网，要靠 STUN / TURN
- **音视频编解码**：浏览器内置 VP8 / VP9 / H.264 / Opus，开箱即用

## 2. 三件套：媒体 / 连接 / 信令

WebRTC 把三件事分得很清：

| 责任 | API | 谁在做 |
|---|---|---|
| **媒体** | `getUserMedia` / `getDisplayMedia` | 浏览器（摄像头、麦、屏幕）|
| **传输** | `RTCPeerConnection` | 浏览器（DTLS+SRTP，P2P）|
| **信令** | 自己写！本 demo 用 WebSocket | **后端的活** |

> ⚠️ WebRTC 标准故意**没规定**信令协议。你想用 WS / SSE / HTTP / 信鸽都行，因为不同业务的房间逻辑差异太大。

## 3. 握手时序（本 Demo）

```mermaid
sequenceDiagram
  participant A as 浏览器 A (先到)
  participant S as FastAPI 信令服
  participant B as 浏览器 B (后到)

  A->>S: WS 连接 (token, room)
  S-->>A: 暂时无对端，等
  B->>S: WS 连接 (token, room)
  S-->>B: ready { peer: A 信息 }     # 后到者发起 offer
  S-->>A: peer-joined { B 信息 }

  Note over B: 拿摄像头 + 创建 PC + addTrack
  B->>B: pc.createOffer() → setLocalDescription
  B->>S: { type: offer, sdp }
  S->>A: 原样转发 (附 from)

  A->>A: setRemoteDescription(offer)
  A->>A: createAnswer() → setLocalDescription
  A->>S: { type: answer, sdp }
  S->>B: 原样转发

  Note over A,B: onicecandidate 持续触发
  A-->>S: { type: ice, candidate }
  S-->>B: 转发
  B-->>S: { type: ice, candidate }
  S-->>A: 转发

  Note over A,B: DTLS+SRTP 握手 → P2P 通道<br/>onconnectionstatechange = "connected"
  A->>B: 音视频 RTP 包（直连，不走服务器）
```

## 4. 关键代码片段

### 4.1 拿摄像头

```ts
const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
localVideo.srcObject = stream;
```

`getDisplayMedia` 用法一致，浏览器弹「选择窗口/屏幕」弹窗。

### 4.2 创建 PeerConnection

```ts
const pc = new RTCPeerConnection({
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
});

// 加本地流
stream.getTracks().forEach((t) => pc.addTrack(t, stream));

// ICE 候选 → 通过信令通道发给对端
pc.onicecandidate = (e) => {
  if (e.candidate) ws.send({ type: 'ice', candidate: e.candidate.toJSON() });
};

// 远端轨道
pc.ontrack = (e) => { remoteVideo.srcObject = e.streams[0]; };
```

### 4.3 屏幕共享：用 replaceTrack 切换

```ts
const screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
const screenTrack = screenStream.getVideoTracks()[0];
const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
await sender.replaceTrack(screenTrack);    // 平滑切换，不用重新协商
screenTrack.onended = () => sender.replaceTrack(cameraTrack);  // 用户停了共享 → 切回摄像头
```

`replaceTrack` 是 WebRTC 的妙招：可以无缝切换源（摄像头 ↔ 屏幕 ↔ 虚拟摄像头），不需要重新 createOffer。

### 4.4 后端信令（核心 ≈ 30 行）

```python
@router.websocket('/ws')
async def signal_ws(ws, token, room):
    user = await auth_ws(token)
    room_state = _rooms[room]
    if len(room_state.peers) >= 2:
        await ws.send_json({ "type": "room-full" })
        await ws.close(); return
    room_state.peers.append(Peer(ws, user))

    if len(room_state.peers) == 2:
        await ws.send_json({ "type": "ready", "peer": room_state.peers[0].info })
        await room_state.peers[0].ws.send_json({ "type": "peer-joined", **user.info })

    async for text in ws.iter_text():
        msg = json.loads(text)
        if msg['type'] in {'offer','answer','ice','bye'}:
            peer = next(p for p in room_state.peers if p.ws is not ws)
            await peer.ws.send_json({**msg, 'from': user.id})
```

服务端**只转发不解析 SDP**，所以可以加密、可以换任意编解码、可以做端到端 E2EE 而服务端无感知。

## 5. NAT 穿透 / STUN / TURN

| 服务器 | 干什么 | 演示是否需要 |
|---|---|---|
| **STUN** | 告诉客户端「你的公网 IP:port 是 X」 | 公开 STUN 即可（本 demo 用 Google STUN）|
| **TURN** | 当 P2P 打不通时（对称 NAT、企业 NAT），中转 SRTP 流量 | 跨网部署**必备**，否则约 20% 用户连不上 |
| **SFU / MCU** | 3 人以上多方通话路由 | 1v1 不需要 |

> 本 demo 在同一台机器开两个标签，浏览器之间走 host candidate 直连，不需要 STUN/TURN 也能跑。换网就要 TURN（自建 coturn 或买现成服务）。

## 6. 常见坑

| 现象 | 原因 |
|---|---|
| `getUserMedia` 返回 NotAllowedError | 用户拒绝；或非 HTTPS / 非 localhost |
| 两端都连上信令，但视频黑屏 | ICE 没打通，需要 TURN；或者 addTrack 漏了 |
| 切换屏幕共享后远端没变 | 用 `replaceTrack` 而不是 removeTrack + addTrack |
| iOS Safari 视频不自动播放 | `<video>` 必须 `muted` 且 `playsInline` |
| 连接 5~10 秒后突然断 | ICE keepalive 失败；TURN 计费过期；防火墙拦 UDP |
