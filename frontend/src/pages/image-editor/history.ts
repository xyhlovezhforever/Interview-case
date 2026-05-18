/**
 * 命令模式 + 简化版 undo/redo：直接保存「整张画布快照」到栈里。
 *
 * 折中说明：
 * - 严谨的命令模式应该把"做了什么"封装成 Command 对象，undo 时执行反向。
 * - 但图片编辑里有滤镜、像素操作这种**不可逆**或**反向代价巨大**的操作，
 *   纯命令模式很难写。工业实现（如 Photoshop）的折中是「历史快照」——
 *   每次操作完拍一张 ImageData，undo 时回放。代价是内存大。
 * - 本 demo 用最小堆（最多 30 张）控制内存。
 */
export class HistoryStack {
  private undoStack: ImageData[] = [];
  private redoStack: ImageData[] = [];
  private max: number;

  constructor(max = 30) {
    this.max = max;
  }

  push(snap: ImageData) {
    this.undoStack.push(snap);
    if (this.undoStack.length > this.max) this.undoStack.shift();
    this.redoStack = [];
  }

  /** 当前栈顶 = "现在的画面"。undo 是把栈顶弹掉到 redo，返回新的栈顶。 */
  undo(): ImageData | null {
    if (this.undoStack.length <= 1) return null;
    const popped = this.undoStack.pop()!;
    this.redoStack.push(popped);
    return this.undoStack[this.undoStack.length - 1];
  }

  redo(): ImageData | null {
    const snap = this.redoStack.pop();
    if (!snap) return null;
    this.undoStack.push(snap);
    return snap;
  }

  canUndo() { return this.undoStack.length > 1; }
  canRedo() { return this.redoStack.length > 0; }

  reset(initial?: ImageData) {
    this.undoStack = initial ? [initial] : [];
    this.redoStack = [];
  }
}
