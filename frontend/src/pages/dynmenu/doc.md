# 动态菜单权限路由

## 1. 场景与问题

企业系统的菜单因角色不同而差异巨大。如果前端把所有菜单写死，用隐藏/禁用来控制：

- 安全性差：路由仍然存在，直接访问 URL 就能绕过
- 维护困难：新加功能要改前端代码
- 灵活性差：无法为特定用户个性化配置

**目标**：后端基于 DB 中的权限配置，动态下发当前用户能看到的菜单，前端按需注册路由。

## 2. 数据模型

```sql
CREATE TABLE menus (
  id          INT PRIMARY KEY,
  parent_id   INT DEFAULT 0,       -- 0 = 顶级菜单
  name        VARCHAR(50),
  path        VARCHAR(200),        -- 前端路由路径
  icon        VARCHAR(50),
  type        ENUM('menu','button'),-- menu=显示 / button=控制按钮可见性
  permission  VARCHAR(100),        -- 权限码，NULL=无需权限
  order_num   INT DEFAULT 0,
  component   VARCHAR(200)         -- 前端组件路径（可选）
);
```

## 3. 后端过滤逻辑

```python
def get_user_menus(user_id: int) -> list[Menu]:
    perms = get_user_permissions(user_id)   # 从角色->权限表联查
    
    all_menus = Menu.query.all()
    visible = [
        m for m in all_menus
        if m.permission is None or m.permission in perms
    ]
    # 确保父节点也显示
    ensure_parents_visible(visible, all_menus)
    return build_tree(visible)
```

## 4. 前端动态路由（React Router v6）

```ts
// 登录后
const { menus, button_permissions } = await api.getMenus();
store.dispatch(setMenus(menus));
store.dispatch(setButtonPerms(button_permissions));

// 动态注册路由（React Router v6 目前不支持 addRoute，用条件渲染替代）
// Vue Router 可直接 router.addRoute()
const dynamicRoutes = menus.map(m => ({
  path: m.path,
  element: lazy(() => import(`@/pages${m.component}`)),
}));
```

React 的做法：根据 store 中的路由列表，条件渲染 `<Route>` 组件（或用 createBrowserRouter 重新创建 router）。

## 5. 按钮级权限

```tsx
// 权限钩子
function usePermission(code: string): boolean {
  const perms = useStore(s => s.buttonPermissions);
  return perms.includes(code);
}

// 使用
function UserList() {
  const canCreate = usePermission('user:create');
  const canDelete = usePermission('user:delete');
  
  return (
    <>
      {canCreate && <Button>新建用户</Button>}
      <Table columns={[
        ...cols,
        canDelete && { title: '操作', render: () => <Button danger>删除</Button> }
      ].filter(Boolean)} />
    </>
  );
}
```

## 6. 面试追问

**Q: 前端路由守卫和后端权限校验，哪个更重要？**  
A: 后端更重要。前端守卫只是 UX 优化（避免用户看到 403 页面），真正的安全必须靠后端每个接口都校验权限。前端代码是可以被篡改的。

**Q: 用户退出后如何清除动态路由？**  
A: React 中：重置 router（重新 createBrowserRouter）或刷新页面；Vue 中：router.removeRoute(name) 逐个清除，或直接 location.reload()。

**Q: 菜单数据缓存多长时间？**  
A: 通常缓存在内存/sessionStorage，token 刷新或用户角色变更时清空重拉。不能缓存太久，否则权限变更不生效。
