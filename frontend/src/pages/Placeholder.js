import { jsx as _jsx } from "react/jsx-runtime";
import { Result } from 'antd';
export default function Placeholder({ title }) {
    return (_jsx("div", { style: { padding: 48 }, children: _jsx(Result, { status: "info", title: title, subTitle: "\u8BE5\u573A\u666F\u5C06\u5728\u540E\u7EED Phase \u4E2D\u5B9E\u73B0 \u2014 \u8BE6\u89C1\u6839\u76EE\u5F55 README\u3002" }) }));
}
