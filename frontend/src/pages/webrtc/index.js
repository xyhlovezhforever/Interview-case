import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Badge, Button, Card, Input, Space, Tag, Typography } from 'antd';
import { AudioMutedOutlined, AudioOutlined, DesktopOutlined, PhoneOutlined, VideoCameraOutlined, VideoCameraAddOutlined, } from '@ant-design/icons';
import SceneShell from '@/components/SceneShell';
import { useAuthStore } from '@/store/auth';
import doc from './doc.md?raw';
import steps from './steps.md?raw';
const { Text } = Typography;
const ICE_SERVERS = [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
];
function Demo() {
    const { accessToken } = useAuthStore();
    const [room, setRoom] = useState('default');
    const [activeRoom, setActiveRoom] = useState(null);
    const [status, setStatus] = useState('idle');
    const [peerName, setPeerName] = useState('');
    const [error, setError] = useState('');
    const [logs, setLogs] = useState([]);
    const wsRef = useRef(null);
    const pcRef = useRef(null);
    const localStreamRef = useRef(null);
    const screenStreamRef = useRef(null);
    const isCallerRef = useRef(false);
    const localVideoRef = useRef(null);
    const remoteVideoRef = useRef(null);
    const [audioEnabled, setAudioEnabled] = useState(true);
    const [videoEnabled, setVideoEnabled] = useState(true);
    const [sharing, setSharing] = useState(false);
    const log = (msg) => {
        setLogs((prev) => [...prev.slice(-30), `${new Date().toLocaleTimeString()} ${msg}`]);
    };
    const wsUrl = useMemo(() => {
        if (!accessToken || !activeRoom)
            return null;
        return `ws://${location.host}/api/webrtc/ws?token=${encodeURIComponent(accessToken)}&room=${encodeURIComponent(activeRoom)}`;
    }, [accessToken, activeRoom]);
    // 进房：getUserMedia + 建立 WS + 建 PeerConnection
    useEffect(() => {
        if (!wsUrl)
            return;
        let cancelled = false;
        (async () => {
            try {
                // 1) 拿摄像头/麦克风
                const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
                if (cancelled) {
                    stream.getTracks().forEach((t) => t.stop());
                    return;
                }
                localStreamRef.current = stream;
                if (localVideoRef.current)
                    localVideoRef.current.srcObject = stream;
                log('已获取本地音视频');
            }
            catch (e) {
                setError(`无法获取摄像头/麦克风：${e.message}`);
                setStatus('closed');
                return;
            }
            // 2) PeerConnection
            const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
            pcRef.current = pc;
            // 把本地流加入
            localStreamRef.current.getTracks().forEach((t) => pc.addTrack(t, localStreamRef.current));
            pc.onicecandidate = (ev) => {
                if (ev.candidate && wsRef.current?.readyState === WebSocket.OPEN) {
                    wsRef.current.send(JSON.stringify({ type: 'ice', candidate: ev.candidate.toJSON() }));
                }
            };
            pc.ontrack = (ev) => {
                if (remoteVideoRef.current) {
                    remoteVideoRef.current.srcObject = ev.streams[0];
                    log('收到远端轨道');
                }
            };
            pc.onconnectionstatechange = () => {
                log(`PC 状态: ${pc.connectionState}`);
                if (pc.connectionState === 'connected')
                    setStatus('in-call');
                if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
                    setStatus('closed');
                }
            };
            // 3) WebSocket 信令
            const ws = new WebSocket(wsUrl);
            wsRef.current = ws;
            setStatus('waiting');
            ws.onopen = () => log('信令通道已连接，等待对端...');
            ws.onmessage = async (e) => {
                let msg;
                try {
                    msg = JSON.parse(e.data);
                }
                catch {
                    return;
                }
                const pc = pcRef.current;
                if (!pc)
                    return;
                if (msg.type === 'pong')
                    return;
                if (msg.type === 'room-full') {
                    setError('房间已满（演示版限制 2 人，更多需 SFU）');
                    ws.close();
                    return;
                }
                if (msg.type === 'ready') {
                    // 我是后到者 → 发起 offer
                    isCallerRef.current = true;
                    setPeerName(msg.peer?.display_name || msg.peer?.username || '对端');
                    setStatus('connecting');
                    log('对端已在房间，我作为呼叫方发起 offer');
                    const offer = await pc.createOffer();
                    await pc.setLocalDescription(offer);
                    ws.send(JSON.stringify({ type: 'offer', sdp: offer.sdp }));
                    return;
                }
                if (msg.type === 'peer-joined') {
                    setPeerName(msg.display_name || msg.username || '对端');
                    setStatus('connecting');
                    log(`对端加入: ${msg.username}，等待 offer`);
                    return;
                }
                if (msg.type === 'offer') {
                    // 我是先到者 → 接受
                    isCallerRef.current = false;
                    await pc.setRemoteDescription({ type: 'offer', sdp: msg.sdp });
                    const answer = await pc.createAnswer();
                    await pc.setLocalDescription(answer);
                    ws.send(JSON.stringify({ type: 'answer', sdp: answer.sdp }));
                    log('已发送 answer');
                    return;
                }
                if (msg.type === 'answer') {
                    await pc.setRemoteDescription({ type: 'answer', sdp: msg.sdp });
                    log('收到 answer，握手完成');
                    return;
                }
                if (msg.type === 'ice' && msg.candidate) {
                    try {
                        await pc.addIceCandidate(msg.candidate);
                    }
                    catch (err) {
                        log(`addIceCandidate 失败: ${err.message}`);
                    }
                    return;
                }
                if (msg.type === 'peer-left' || msg.type === 'bye') {
                    log('对端离开');
                    setStatus('waiting');
                    setPeerName('');
                    if (remoteVideoRef.current)
                        remoteVideoRef.current.srcObject = null;
                }
            };
            ws.onclose = () => {
                log('信令通道关闭');
                if (!cancelled)
                    setStatus('closed');
            };
            ws.onerror = () => log('信令错误');
        })();
        return () => {
            cancelled = true;
            wsRef.current?.close();
            wsRef.current = null;
            pcRef.current?.close();
            pcRef.current = null;
            localStreamRef.current?.getTracks().forEach((t) => t.stop());
            localStreamRef.current = null;
            screenStreamRef.current?.getTracks().forEach((t) => t.stop());
            screenStreamRef.current = null;
            if (localVideoRef.current)
                localVideoRef.current.srcObject = null;
            if (remoteVideoRef.current)
                remoteVideoRef.current.srcObject = null;
        };
    }, [wsUrl]);
    const joinRoom = () => {
        const r = (room || '').trim() || 'default';
        setError('');
        setLogs([]);
        setStatus('waiting');
        setActiveRoom(r);
    };
    const hangup = () => {
        try {
            wsRef.current?.send(JSON.stringify({ type: 'bye' }));
        }
        catch { /* ignore */ }
        wsRef.current?.close();
        pcRef.current?.close();
        pcRef.current = null;
        setActiveRoom(null);
        setStatus('idle');
        setPeerName('');
    };
    const toggleAudio = () => {
        const enabled = !audioEnabled;
        localStreamRef.current?.getAudioTracks().forEach((t) => (t.enabled = enabled));
        setAudioEnabled(enabled);
    };
    const toggleVideo = () => {
        const enabled = !videoEnabled;
        localStreamRef.current?.getVideoTracks().forEach((t) => (t.enabled = enabled));
        setVideoEnabled(enabled);
    };
    const toggleShare = async () => {
        const pc = pcRef.current;
        if (!pc)
            return;
        if (sharing) {
            // 切回摄像头
            screenStreamRef.current?.getTracks().forEach((t) => t.stop());
            screenStreamRef.current = null;
            const cam = localStreamRef.current?.getVideoTracks()[0];
            const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
            if (sender && cam)
                await sender.replaceTrack(cam);
            if (localVideoRef.current)
                localVideoRef.current.srcObject = localStreamRef.current;
            setSharing(false);
            log('停止屏幕共享');
            return;
        }
        try {
            const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
            screenStreamRef.current = stream;
            const track = stream.getVideoTracks()[0];
            const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
            if (sender)
                await sender.replaceTrack(track);
            if (localVideoRef.current)
                localVideoRef.current.srcObject = stream;
            track.onended = () => toggleShare();
            setSharing(true);
            log('开始屏幕共享');
        }
        catch (e) {
            log(`屏幕共享失败: ${e.message}`);
        }
    };
    const statusInfo = {
        idle: { color: 'default', text: '未通话' },
        waiting: { color: 'processing', text: '等待对端' },
        connecting: { color: 'warning', text: 'WebRTC 握手中' },
        'in-call': { color: 'success', text: '通话中' },
        closed: { color: 'error', text: '已断开' },
    }[status];
    return (_jsxs("div", { style: { display: 'flex', gap: 16, flexWrap: 'wrap' }, children: [_jsxs(Card, { size: "small", title: _jsxs(Space, { children: [_jsx(Badge, { status: statusInfo.color }), _jsx(VideoCameraOutlined, {}), " WebRTC 1v1", _jsx(Tag, { color: "blue", children: statusInfo.text }), peerName && _jsxs(Tag, { color: "purple", children: ["\u5BF9\u7AEF: ", peerName] })] }), extra: _jsxs(Space, { children: [_jsx(Input, { size: "small", value: room, onChange: (e) => setRoom(e.target.value), placeholder: "\u623F\u95F4\u53F7", style: { width: 120 }, disabled: status !== 'idle' && status !== 'closed', onPressEnter: joinRoom }), status === 'idle' || status === 'closed' ? (_jsx(Button, { size: "small", type: "primary", icon: _jsx(VideoCameraAddOutlined, {}), onClick: joinRoom, children: "\u8FDB\u5165\u623F\u95F4" })) : (_jsx(Button, { size: "small", danger: true, icon: _jsx(PhoneOutlined, {}), onClick: hangup, children: "\u6302\u65AD" }))] }), style: { flex: 1, minWidth: 700 }, children: [error && _jsx(Alert, { type: "error", message: error, style: { marginBottom: 12 } }), _jsxs("div", { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }, children: [_jsx(VideoBox, { label: "\u672C\u5730", video: localVideoRef, placeholder: "\u672A\u5F00\u542F\u6444\u50CF\u5934", muted: true }), _jsx(VideoBox, { label: "\u8FDC\u7AEF", video: remoteVideoRef, placeholder: peerName ? '等待视频流...' : '等待对端加入' })] }), _jsxs("div", { style: { marginTop: 12, display: 'flex', gap: 8, flexWrap: 'wrap' }, children: [_jsx(Button, { icon: audioEnabled ? _jsx(AudioOutlined, {}) : _jsx(AudioMutedOutlined, {}), onClick: toggleAudio, disabled: status === 'idle' || status === 'closed', type: audioEnabled ? 'default' : 'primary', danger: !audioEnabled, children: audioEnabled ? '麦克风开' : '麦克风关' }), _jsx(Button, { icon: _jsx(VideoCameraOutlined, {}), onClick: toggleVideo, disabled: status === 'idle' || status === 'closed', type: videoEnabled ? 'default' : 'primary', danger: !videoEnabled, children: videoEnabled ? '摄像头开' : '摄像头关' }), _jsx(Button, { icon: _jsx(DesktopOutlined, {}), onClick: toggleShare, type: sharing ? 'primary' : 'default', disabled: status !== 'in-call' && status !== 'connecting', children: sharing ? '停止共享' : '屏幕共享' })] })] }), _jsxs(Card, { size: "small", title: "\u4FE1\u4EE4\u65E5\u5FD7", style: { width: 320 }, children: [_jsx("div", { style: { maxHeight: 380, overflowY: 'auto', fontFamily: 'monospace', fontSize: 12 }, children: logs.length === 0 ? _jsx(Text, { type: "secondary", children: "\u5C1A\u65E0\u65E5\u5FD7" }) : logs.map((l, i) => _jsx("div", { children: l }, i)) }), _jsx("div", { style: { marginTop: 10, borderTop: '1px dashed #e5e7eb', paddingTop: 8 }, children: _jsx(Text, { type: "secondary", style: { fontSize: 11 }, children: "\uD83D\uDCA1 \u540C\u4E00\u53F0\u673A\u5668\u5F00\u4E24\u4E2A\u6807\u7B7E\uFF08\u5176\u4E2D\u4E00\u4E2A\u65E0\u75D5\u6362\u8D26\u53F7\uFF09\u8FDB\u5165\u540C\u4E00 room\uFF0C\u5373\u53EF\u770B\u5230 1v1 \u901A\u8BDD" }) })] })] }));
}
function VideoBox({ label, video, placeholder, muted = false, }) {
    const [hasStream, setHasStream] = useState(false);
    useEffect(() => {
        const el = video.current;
        if (!el)
            return;
        const onPlay = () => setHasStream(true);
        const onEmptied = () => setHasStream(false);
        el.addEventListener('playing', onPlay);
        el.addEventListener('emptied', onEmptied);
        return () => {
            el.removeEventListener('playing', onPlay);
            el.removeEventListener('emptied', onEmptied);
        };
    }, [video]);
    return (_jsxs("div", { children: [_jsx("div", { style: { fontSize: 12, color: '#6b7280', marginBottom: 4 }, children: label }), _jsxs("div", { style: {
                    width: '100%',
                    aspectRatio: '16/9',
                    background: '#000',
                    borderRadius: 6,
                    position: 'relative',
                    overflow: 'hidden',
                }, children: [_jsx("video", { ref: video, autoPlay: true, playsInline: true, muted: muted, style: { width: '100%', height: '100%', objectFit: 'cover' } }), !hasStream && (_jsx("div", { style: {
                            position: 'absolute',
                            inset: 0,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color: '#94a3b8',
                            fontSize: 12,
                            pointerEvents: 'none',
                        }, children: placeholder }))] })] }));
}
export default function WebRTCPage() {
    return _jsx(SceneShell, { title: "WebRTC 1v1 \u89C6\u9891\u901A\u8BDD", icon: "\uD83D\uDCF9", demo: _jsx(Demo, {}), doc: doc, steps: steps });
}
