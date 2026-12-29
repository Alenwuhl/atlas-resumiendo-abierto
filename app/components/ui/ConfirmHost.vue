<script setup lang="ts">
// The single confirm dialog, mounted once in app.vue. Any code can await
// useConfirm().confirm({...}) for a destructive action; this renders the prompt
// and resolves the promise. Routine toggles must not use it.
import Button from '~/components/ui/Button.vue'
import Modal from '~/components/ui/Modal.vue'

const { state, answer } = useConfirm()
</script>

<template>
  <Modal
    :model-value="!!state"
    :title="state?.title ?? ''"
    layer="confirm"
    @update:model-value="(v) => { if (!v) answer(false) }"
  >
    <p v-if="state?.message" class="confirm__msg">{{ state.message }}</p>
    <template #actions>
      <Button variant="ghost" @click="answer(false)">{{ state?.cancelLabel ?? 'Cancelar' }}</Button>
      <Button
        :variant="state?.tone === 'danger' ? 'danger' : 'primary'"
        @click="answer(true)"
      >
        {{ state?.confirmLabel ?? 'Confirmar' }}
      </Button>
    </template>
  </Modal>
</template>

<style scoped>
.confirm__msg {
  font-size: var(--fs-1);
  color: var(--gris-ink);
  line-height: 1.5;
}
</style>
