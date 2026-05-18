import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { Alert, Button, Card, Descriptions, Divider, Space, Table, Tag, Timeline, Typography, message } from 'antd';
import { useState } from 'react';
import SceneShell from '@/components/SceneShell';
import { useAuthStore } from '@/store/auth';
import client from '@/api/client';
import doc from './doc.md?raw';
import steps from './steps.md?raw';
const { Text, Paragraph } = Typography;
const PROBE_APIS = [
    { code: 'seckill:join', label: '查询秒杀活动 (seckill:join)', method: 'get', url: '/seckill/activities' },
    { code: 'seckill:manage', label: '预热秒杀库存 (seckill:manage, 仅 admin)', method: 'post', url: '/seckill/admin/warmup' },
    { code: 'lowcode:edit', label: '加载低代码 schema (lowcode:edit, 仅 admin)', method: 'get', url: '/lowcode/schemas' },
    { code: 'chat:send', label: '聊天历史 (chat:send)', method: 'get', url: '/chat/history?room_id=lobby&limit=1' },
];
function Demo() {
    const { user, accessToken, refreshToken, setTokens, clear } = useAuthStore();
    const [results, setResults] = useState({});
    const [refreshing, setRefreshing] = useState(false);
    const [replaying, setReplaying] = useState(false);
    // 保留「上一个 refresh token」用于演示重放
    const [prevRefresh, setPrevRefresh] = useState(null);
    const [logs, setLogs] = useState([]);
    const addLog = (entry) => {
        setLogs((p) => [entry, ...p].slice(0, 8));
    };
    const probe = async (key, method, url) => {
        try {
            const resp = method === 'get' ? await client.get(url) : await client.post(url);
            setResults((p) => ({ ...p, [key]: { status: resp.status, body: JSON.stringify(resp.data).slice(0, 200) } }));
        }
        catch (e) {
            setResults((p) => ({
                ...p,
                [key]: {
                    status: e?.response?.status ?? 0,
                    body: JSON.stringify(e?.response?.data ?? { error: e?.message }).slice(0, 200),
                },
            }));
        }
    };
    const manualRefresh = async () => {
        if (!refreshToken)
            return;
        setRefreshing(true);
        const oldToken = refreshToken;
        const oldJti = parseJwt(oldToken)?.jti;
        try {
            const { data } = await client.post('/auth/refresh', { refresh_token: oldToken });
            const newJti = parseJwt(data.refresh_token)?.jti;
            setTokens(data.access_token, data.refresh_token);
            // 保留旧 token,用于稍后演示「重放攻击会被拒绝」
            setPrevRefresh(oldToken);
            addLog({
                ts: new Date().toLocaleTimeString(),
                action: 'rotate',
                oldJti: oldJti?.slice(0, 8),
                newJti: newJti?.slice(0, 8),
                status: 'success',
            });
            message.success(`refresh 成功 · 新 jti=${newJti?.slice(0, 8)}…`);
        }
        catch (e) {
            addLog({
                ts: new Date().toLocaleTimeString(),
                action: 'rotate',
                oldJti: oldJti?.slice(0, 8),
                status: 'fail',
                detail: e?.response?.data?.detail,
            });
            message.error(e?.response?.data?.detail ?? 'refresh 失败');
        }
        finally {
            setRefreshing(false);
        }
    };
    const replayOldRefresh = async () => {
        if (!prevRefresh)
            return;
        setReplaying(true);
        const oldJti = parseJwt(prevRefresh)?.jti;
        try {
            await client.post('/auth/refresh', { refresh_token: prevRefresh });
            // 不应该走到这里
            addLog({
                ts: new Date().toLocaleTimeString(),
                action: 'replay',
                oldJti: oldJti?.slice(0, 8),
                status: 'success',
                detail: '⚠️ 异常：旧 token 不该成功',
            });
            message.warning('⚠️ 不应该成功！后端可能有 bug');
        }
        catch (e) {
            addLog({
                ts: new Date().toLocaleTimeString(),
                action: 'replay',
                oldJti: oldJti?.slice(0, 8),
                status: 'fail',
                detail: e?.response?.data?.detail,
            });
            message.success(`✅ 重放被拒绝：${e?.response?.data?.detail ?? '已失效'}`);
        }
        finally {
            setReplaying(false);
        }
    };
    const parsedAccess = accessToken ? parseJwt(accessToken) : null;
    const parsedRefresh = refreshToken ? parseJwt(refreshToken) : null;
    const parsedPrev = prevRefresh ? parseJwt(prevRefresh) : null;
    return (_jsxs(Space, { direction: "vertical", size: "large", style: { width: '100%' }, children: [_jsx(Alert, { type: "info", showIcon: true, message: "\u5F53\u524D\u767B\u5F55\u6001", description: _jsxs("div", { children: ["\u7528\u6237: ", _jsx(Text, { strong: true, children: user?.username }), " \u00B7 \u89D2\u8272:", ' ', user?.roles.map((r) => (_jsx(Tag, { color: r === 'admin' ? 'gold' : 'blue', children: r }, r))), ' ', "\u00B7 \u6743\u9650: ", user?.permissions.map((p) => _jsx(Tag, { children: p }, p))] }) }), _jsxs(Card, { title: "\uD83D\uDD0D \u89E3\u6790\u5F53\u524D access / refresh token", size: "small", children: [_jsxs(Descriptions, { column: 1, bordered: true, size: "small", children: [_jsx(Descriptions.Item, { label: "access payload", children: _jsx("pre", { style: { margin: 0, fontSize: 12 }, children: JSON.stringify(parsedAccess, null, 2) }) }), _jsx(Descriptions.Item, { label: _jsxs("span", { children: ["refresh payload ", _jsx(Tag, { color: "green", style: { marginLeft: 4 }, children: "\u5F53\u524D" })] }), children: _jsx("pre", { style: { margin: 0, fontSize: 12 }, children: JSON.stringify(parsedRefresh, null, 2) }) }), parsedPrev && (_jsx(Descriptions.Item, { label: _jsxs("span", { children: ["\u4E0A\u4E00\u4E2A refresh ", _jsx(Tag, { color: "red", style: { marginLeft: 4 }, children: "\u5DF2\u4F5C\u5E9F" })] }), children: _jsx("pre", { style: { margin: 0, fontSize: 12 }, children: JSON.stringify(parsedPrev, null, 2) }) }))] }), _jsx(Divider, {}), _jsxs(Space, { wrap: true, children: [_jsx(Button, { type: "primary", loading: refreshing, onClick: manualRefresh, children: "\u2460 \u624B\u52A8\u89E6\u53D1 refresh \u65CB\u8F6C" }), _jsx(Button, { danger: true, loading: replaying, disabled: !prevRefresh, onClick: replayOldRefresh, children: "\u2461 \u7528\u65E7 refresh \u91CD\u8BD5 (\u6A21\u62DF\u91CD\u653E\u653B\u51FB)" }), _jsx(Button, { onClick: clear, children: "\u6E05\u9664\u672C\u5730 token" })] }), _jsxs(Paragraph, { type: "secondary", style: { marginTop: 12, fontSize: 12, marginBottom: 0 }, children: [_jsx("b", { children: "\u6F14\u793A\u6D41\u7A0B" }), "\uFF1A\u70B9 \u2460 \u65CB\u8F6C\u4E00\u6B21 \u2192 refresh \u7684 ", _jsx("code", { children: "jti" }), " \u53D8\u4E86 \u2192 \u518D\u70B9 \u2461 \u7528\u65E7 refresh \u91CD\u8BD5 \u2192 \u540E\u7AEF\u8FD4\u56DE ", _jsx(Tag, { color: "red", children: "401 refresh \u5DF2\u5931\u6548" }), "\u3002\u8FD9\u5C31\u662F\u300C\u65CB\u8F6C\u9632\u91CD\u653E\u300D\u7684\u5B89\u5168\u4FDD\u8BC1\u3002", _jsx("br", {}), "\u53EF\u4EE5\u53CD\u590D\u70B9 \u2460 \u591A\u6B21\uFF0C\u6BCF\u6B21\u90FD\u628A\u5F53\u524D refresh \u65CB\u8F6C\u6210\u65B0\u7684\uFF1B\u70B9 \u2461 \u4F1A\u62FF\u5F53\u65F6\u4FDD\u5B58\u7684\u65E7 refresh \u53BB\u91CD\u653E\uFF0C\u6C38\u8FDC\u5931\u8D25\u3002"] })] }), logs.length > 0 && (_jsx(Card, { title: "\uD83D\uDCDC \u65CB\u8F6C\u65E5\u5FD7", size: "small", children: _jsx(Timeline, { items: logs.map((log) => ({
                        color: log.status === 'success' ? 'green' : 'red',
                        children: (_jsxs(Space, { direction: "vertical", size: 0, children: [_jsxs(Space, { children: [_jsx(Text, { type: "secondary", style: { fontSize: 11 }, children: log.ts }), _jsx(Tag, { color: log.action === 'rotate' ? 'blue' : 'orange', children: log.action === 'rotate' ? '旋转' : '重放' }), _jsx(Tag, { color: log.status === 'success' ? 'green' : 'red', children: log.status === 'success' ? '✅ 成功' : '❌ 失败' })] }), _jsxs(Text, { style: { fontSize: 12 }, children: [log.action === 'rotate' && log.status === 'success' && (_jsxs(_Fragment, { children: ["\u65E7 jti ", _jsxs("code", { children: [log.oldJti, "\u2026"] }), " \u5DF2\u5220\u9664\uFF0C\u65B0 jti ", _jsxs("code", { children: [log.newJti, "\u2026"] }), " \u5DF2\u5199\u5165\u767D\u540D\u5355"] })), log.action === 'replay' && log.status === 'fail' && (_jsxs(_Fragment, { children: ["\u7528\u65E7 jti ", _jsxs("code", { children: [log.oldJti, "\u2026"] }), " \u91CD\u8BD5 \u2192 ", log.detail] })), log.action === 'rotate' && log.status === 'fail' && (_jsxs(_Fragment, { children: ["jti ", _jsxs("code", { children: [log.oldJti, "\u2026"] }), " \u65CB\u8F6C\u5931\u8D25\uFF1A", log.detail] }))] })] })),
                    })) }) })), _jsxs(Card, { title: "\uD83C\uDFAF \u63A5\u53E3\u6743\u9650\u63A2\u9488 (\u6309\u5F53\u524D\u8D26\u53F7\u5B9E\u9645\u6743\u9650\u62E8\u53F7)", size: "small", children: [_jsx(Table, { size: "small", pagination: false, rowKey: "code", dataSource: PROBE_APIS, columns: [
                            { title: '接口', dataIndex: 'label', key: 'label' },
                            {
                                title: '当前账号有权限?',
                                key: 'has',
                                render: (_, r) => (user?.permissions.includes(r.code) ? _jsx(Tag, { color: "green", children: "\u662F" }) : _jsx(Tag, { color: "red", children: "\u5426" })),
                            },
                            {
                                title: '操作',
                                key: 'op',
                                render: (_, r) => (_jsx(Button, { size: "small", onClick: () => probe(r.code, r.method, r.url), children: "\u8C03\u7528" })),
                            },
                            {
                                title: '结果',
                                key: 'res',
                                render: (_, r) => {
                                    const v = results[r.code];
                                    if (!v)
                                        return _jsx(Text, { type: "secondary", children: "\u672A\u8C03\u7528" });
                                    const color = v.status === 200 ? 'green' : v.status === 403 ? 'orange' : v.status === 401 ? 'red' : 'default';
                                    return (_jsxs(Space, { direction: "vertical", size: 0, children: [_jsxs(Tag, { color: color, children: ["HTTP ", v.status] }), _jsx(Text, { style: { fontSize: 11 }, type: "secondary", copyable: true, children: v.body })] }));
                                },
                            },
                        ] }), _jsxs(Paragraph, { type: "secondary", style: { marginTop: 12, fontSize: 12, marginBottom: 0 }, children: ["\uD83D\uDFE2 200 = \u901A\u8FC7 \u00B7 \uD83D\uDFE0 403 = \u88AB\u6743\u9650\u4F9D\u8D56\u62E6\u622A (", _jsx("code", { children: "require_permission" }), ") \u00B7 \uD83D\uDD34 401 = \u672A\u767B\u5F55\u6216 token \u5931\u6548"] })] })] }));
}
function parseJwt(token) {
    try {
        const payload = token.split('.')[1];
        return JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
    }
    catch {
        return null;
    }
}
export default function AuthDemo() {
    return _jsx(SceneShell, { title: "JWT + RBAC \u9274\u6743", demo: _jsx(Demo, {}), doc: doc, steps: steps });
}
