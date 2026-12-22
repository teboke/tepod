import {ref} from 'vue';

// 搜索词跨路由保留（跳进编辑页再返回时不必重打）。
// open 不在此处保存：返回主页时不应被搜索面板突然盖住。
export const searchQuery = ref('');
