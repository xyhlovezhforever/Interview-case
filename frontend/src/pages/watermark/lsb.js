/**
 * LSB (Least Significant Bit) 盲水印工具。
 *
 * 思路：把要藏的字符串编码成 bit 流，写入图片每个像素 R 通道（红色分量）
 * 的最低有效位。8 个像素藏一个字节，肉眼几乎看不出（R 值 ±1）。
 *
 * 限制：必须导出为 PNG（无损）才能还原；JPEG 等有损压缩会破坏 LSB。
 * 真实工业级方案用 DCT 域水印，对压缩有抗性，但代码量大、计算重。
 */
const HEADER_BITS = 32; // 前 32 bit 存 payload 字节数（最高位优先）
function strToBytes(s) {
    return new TextEncoder().encode(s);
}
function bytesToStr(b) {
    return new TextDecoder().decode(b);
}
/** 在 ImageData 上嵌入字符串。返回新的 ImageData（原对象会被修改）。 */
export function embedWatermark(imageData, payload) {
    const bytes = strToBytes(payload);
    const totalBits = HEADER_BITS + bytes.length * 8;
    const pixelCount = imageData.width * imageData.height;
    if (totalBits > pixelCount) {
        throw new Error(`水印过长：需要 ${totalBits} 像素，但图片只有 ${pixelCount} 像素`);
    }
    const data = imageData.data;
    let bitIndex = 0;
    // 写 header（32 bit 长度）
    const len = bytes.length;
    for (let i = 31; i >= 0; i--) {
        const bit = (len >> i) & 1;
        const pos = bitIndex * 4; // R 通道
        data[pos] = (data[pos] & 0xfe) | bit;
        bitIndex++;
    }
    // 写 payload
    for (let i = 0; i < bytes.length; i++) {
        const byte = bytes[i];
        for (let b = 7; b >= 0; b--) {
            const bit = (byte >> b) & 1;
            const pos = bitIndex * 4;
            data[pos] = (data[pos] & 0xfe) | bit;
            bitIndex++;
        }
    }
    return imageData;
}
/** 从 ImageData 中提取嵌入的字符串。 */
export function extractWatermark(imageData) {
    const data = imageData.data;
    let bitIndex = 0;
    // 读 header
    let len = 0;
    for (let i = 31; i >= 0; i--) {
        const pos = bitIndex * 4;
        const bit = data[pos] & 1;
        len = (len << 1) | bit;
        bitIndex++;
    }
    if (len <= 0 || len > 65535) {
        throw new Error('未检测到有效水印（长度异常）');
    }
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
        let byte = 0;
        for (let b = 7; b >= 0; b--) {
            const pos = bitIndex * 4;
            const bit = data[pos] & 1;
            byte |= bit << b;
            bitIndex++;
        }
        bytes[i] = byte;
    }
    return bytesToStr(bytes);
}
