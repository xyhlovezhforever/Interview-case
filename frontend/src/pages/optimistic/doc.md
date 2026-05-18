# 乐观更新（Optimistic UI）

## 1. 场景与核心问题

用户点赞、收藏、关注时，如果等服务器响应（网络 50~300ms），会明显感觉卡顿。

乐观更新的思路：**假设操作会成功，先更新 UI，后台发请求，失败时回滚**。

## 2. 实现核心

```ts
async function optimisticAction(
  apiCall: () => Promise<void>,
  optimisticUpdate: () => void,   // 立即更新 UI
  revert: () => void,             // 失败时回滚
) {
  optimisticUpdate();             // 1️⃣ 立即响应
  try {
    await apiCall();              // 2️⃣ 等服务器
    // 成功：保留乐观状态
  } catch {
    revert();                     // 3️⃣ 失败：回滚
    toast.error('操作失败，已撤销');
  }
}
```

## 3. 何时适用乐观更新

| 场景 | 适合 | 理由 |
|---|---|---|
| 点赞/收藏/关注 | ✅ | 成功率高，失败影响小 |
| 表单草稿保存 | ✅ | 自动保存，失败提示重试 |
| 已读标记 | ✅ | 幂等，失败不影响数据完整性 |
| 支付/下单 | ❌ | 必须等服务器确认，防超卖/重复扣款 |
| 删除重要数据 | ❌ | 回滚操作体验差，应加确认弹窗 |

## 4. 后端幂等性要求

乐观更新要求后端接口必须**幂等**：

- 重复点赞 = 取消点赞（toggle 语义）
- 网络超时重试不产生重复数据
- 用 `user_id + post_id` 唯一约束替代计数器

## 5. React Query / SWR 的 optimisticUpdate

生产项目通常用 React Query，内置支持：

```ts
const mutation = useMutation({
  mutationFn: () => toggleLike(postId),
  onMutate: async () => {
    await queryClient.cancelQueries({ queryKey: ['posts'] });
    const previous = queryClient.getQueryData(['posts']);
    // 乐观更新缓存
    queryClient.setQueryData(['posts'], old => updateLike(old));
    return { previous };
  },
  onError: (err, _, context) => {
    // 失败回滚
    queryClient.setQueryData(['posts'], context.previous);
  },
  onSettled: () => {
    // 最终刷新
    queryClient.invalidateQueries({ queryKey: ['posts'] });
  },
});
```

## 6. 面试追问

**Q: 乐观更新失败回滚，用户已经看到了变化，体验不会很差吗？**  
A: 对于高成功率操作（点赞），失败率 <0.1%，绝大多数用户永远不会看到回滚。对比等待的卡顿感，乐观更新体验更好。

**Q: 如果用户快速连点（连续点赞-取消-点赞），如何处理？**  
A: 方案 1：防抖，连续操作只发最后一次请求。方案 2：用乐观状态做 toggle 判断，每次操作都发请求（后端幂等处理）。

**Q: 乐观更新和服务器实际状态不一致怎么办？**  
A: 定期（如 30s）或操作完成后 `invalidateQueries` 刷新真实数据，覆盖乐观状态。
