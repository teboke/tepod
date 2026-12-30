import {ref} from 'vue';

// 菜单覆盖层的开合状态：不占用 hash 路由，主页位置与滚动状态原样保留
export const menuOpen = ref(false);

export function openMenu(): void {
  menuOpen.value = true;
}

export function closeMenu(): void {
  menuOpen.value = false;
}
