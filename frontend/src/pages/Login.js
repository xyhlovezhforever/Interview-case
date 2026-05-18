import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Card, Form, Input, Button, message, Tabs, Typography, Divider } from 'antd';
import { UserOutlined, LockOutlined, SmileOutlined } from '@ant-design/icons';
import { useNavigate, useLocation } from 'react-router-dom';
import { useState } from 'react';
import { authApi } from '@/api/auth';
import { useAuthStore } from '@/store/auth';
const { Text } = Typography;
const QUICK = [
    { label: 'admin', username: 'admin', password: 'admin', color: '#7c3aed', desc: '全部权限' },
    { label: 'user', username: 'user', password: 'user', color: '#0891b2', desc: '基础权限' },
];
export default function Login() {
    const navigate = useNavigate();
    const location = useLocation();
    const { setTokens, setUser } = useAuthStore();
    const [loading, setLoading] = useState(false);
    const [tab, setTab] = useState('login');
    const handleSubmit = async (values) => {
        setLoading(true);
        try {
            const data = tab === 'login'
                ? await authApi.login(values.username, values.password)
                : await authApi.register(values.username, values.password, values.display_name);
            setTokens(data.access_token, data.refresh_token);
            const me = await authApi.me();
            setUser(me);
            const from = location.state?.from ?? '/';
            navigate(from, { replace: true });
        }
        catch (e) {
            message.error(e?.response?.data?.detail ?? '操作失败');
        }
        finally {
            setLoading(false);
        }
    };
    const quickLogin = (username, password) => {
        setTab('login');
        handleSubmit({ username, password });
    };
    return (_jsx("div", { className: "login-wrap", children: _jsxs(Card, { className: "login-card", title: _jsxs("div", { style: { textAlign: 'center' }, children: [_jsx("div", { style: { fontSize: 28, marginBottom: 6 }, children: "\uD83D\uDE80" }), _jsx("div", { style: { color: '#fff', fontWeight: 700, fontSize: 17 }, children: "\u5B9E\u6218\u6848\u4F8B" }), _jsx("div", { style: { color: 'rgba(255,255,255,0.65)', fontSize: 12, fontWeight: 400, marginTop: 4 }, children: "FastAPI + React \u5168\u6808\u590D\u6742\u573A\u666F" })] }), styles: { body: { padding: '24px 28px' } }, children: [_jsx(Tabs, { activeKey: tab, onChange: (k) => setTab(k), centered: true, items: [
                        { key: 'login', label: '登录' },
                        { key: 'register', label: '注册账号' },
                    ], style: { marginBottom: 4 } }), _jsxs(Form, { layout: "vertical", onFinish: handleSubmit, autoComplete: "off", children: [_jsx(Form.Item, { name: "username", rules: [{ required: true, min: 2, message: '用户名至少 2 位' }], children: _jsx(Input, { prefix: _jsx(UserOutlined, { style: { color: '#9ca3af' } }), placeholder: "\u7528\u6237\u540D", size: "large" }) }), _jsx(Form.Item, { name: "password", rules: [{ required: true, min: 2, message: '密码至少 2 位' }], children: _jsx(Input.Password, { prefix: _jsx(LockOutlined, { style: { color: '#9ca3af' } }), placeholder: "\u5BC6\u7801", size: "large" }) }), tab === 'register' && (_jsx(Form.Item, { name: "display_name", children: _jsx(Input, { prefix: _jsx(SmileOutlined, { style: { color: '#9ca3af' } }), placeholder: "\u6635\u79F0\uFF08\u53EF\u9009\uFF09", size: "large" }) })), _jsx(Form.Item, { style: { marginBottom: 8 }, children: _jsx(Button, { type: "primary", htmlType: "submit", loading: loading, block: true, size: "large", style: { background: 'linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%)', border: 'none', borderRadius: 8, height: 44 }, children: tab === 'login' ? '登 录' : '注册并登录' }) })] }), _jsx(Divider, { style: { margin: '12px 0', color: '#9ca3af', fontSize: 12 }, children: "\u6F14\u793A\u8D26\u53F7\u4E00\u952E\u767B\u5F55" }), _jsx("div", { className: "login-quick-btn", children: QUICK.map((q) => (_jsxs(Button, { size: "small", onClick: () => quickLogin(q.username, q.password), style: { borderColor: q.color, color: q.color, borderRadius: 20 }, children: [q.label, _jsxs(Text, { type: "secondary", style: { fontSize: 11, marginLeft: 4 }, children: ["(", q.desc, ")"] })] }, q.username))) })] }) }));
}
