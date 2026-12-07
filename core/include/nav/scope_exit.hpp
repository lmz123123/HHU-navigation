#ifndef nav_scope_exit_hpp
#define nav_scope_exit_hpp

namespace nav
{

/// 离开作用域时自动执行 C 资源释放回调，避免在多分支早返回处手写 `goto cleanup`。
template <typename fn> struct scope_exit
{
    fn cleanup;

    explicit scope_exit(fn f) noexcept : cleanup(static_cast<fn &&>(f))
    {
    }

    ~scope_exit() noexcept
    {
        cleanup();
    }

    scope_exit(const scope_exit &) = delete;
    scope_exit &operator=(const scope_exit &) = delete;
};

template <typename fn> scope_exit(fn) -> scope_exit<fn>;

} // namespace nav

#endif
