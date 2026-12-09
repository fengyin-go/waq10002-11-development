import { createRouter, createWebHistory } from 'vue-router'

import Overview from '@/views/Overview.vue'
import WorkbenchView from '@/views/WorkbenchView.vue'
import HandoverRedirect from '@/views/HandoverRedirect.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'overview', component: Overview },
    // 只读交班卡的干净 URL 入口：跳转到 public/handover.html 轻量静态卡。
    { path: '/handover', name: 'handover-card', component: HandoverRedirect },
    { path: '/leak-card', redirect: '/handover' },
    { path: '/leak-handover', redirect: '/handover' },
    { path: '/shift-card', redirect: '/handover' },
    { path: '/turnover-card', redirect: '/handover' },
    { path: '/card', redirect: '/handover' },
    { path: '/:moduleKey', name: 'module', component: WorkbenchView, props: true },
  ],
})

export default router
