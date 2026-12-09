<script setup lang="ts">
import { onMounted } from 'vue'
import { useRoute } from 'vue-router'

// 不带 .html 的 /handover 入口统一跳到零依赖的只读交班卡静态页，
// 保证体积约束与只读边界不经过 Vue 工作台包。
const route = useRoute()
onMounted(() => {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(route.query)) {
    if (typeof value === 'string') query.set(key, value)
  }
  const suffix = query.toString()
  window.location.replace(`/handover.html${suffix ? `?${suffix}` : ''}`)
})
</script>

<template>
  <section class="redirecting" data-testid="handover-redirect">
    <p>正在打开泄漏检测只读交班卡…</p>
    <p><a href="/handover.html">如果没有自动打开，请点这里</a></p>
  </section>
</template>
