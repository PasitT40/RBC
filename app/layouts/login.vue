<script setup lang="ts">
import ThemeToggle from "~/components/ThemeToggle.vue";
</script>

<template>
  <div class="login-shell">
    <div class="login-shell__toggle"><ThemeToggle /></div>
    <div class="login-shell__content">
      <slot />
    </div>
  </div>
</template>

<style scoped>
.login-shell {
  min-height: 100vh;
  padding: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--rbc-login-bg);
}

.login-shell__toggle {
  position: fixed;
  top: 16px;
  right: 16px;
  z-index: 1;
}

.login-shell__content {
  width: 100%;
  max-width: 560px;
}
</style>
