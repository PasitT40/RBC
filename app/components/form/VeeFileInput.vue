<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, useId, watch } from "vue"
import { useField } from "vee-validate"
import type { ImageConstraint } from "~/composables/useImageUpload"
import { useImageUpload } from "~/composables/useImageUpload"
import FieldLabel from "./FieldLabel.vue"
import ConfirmDialog from "~/components/ConfirmDialog.vue"

defineOptions({ inheritAttrs: false })

interface Props {
  name: string
  label?: string
  /** หัวข้อในกล่องวางรูป */
  title?: string
  hint?: string
  accept?: string
  multiple?: boolean
  maxSize?: number
  maxFiles?: number
  aspectRatio?: number
  aspectRatioLabel?: string
  previewUrl?: string   // URL รูปเดิม (ใช้ตอน edit mode)
  previewUrls?: string[]
  sortable?: boolean
  removable?: boolean
  constraint?: ImageConstraint
}

const props = withDefaults(defineProps<Props>(), {
  title: "ลากรูปมาวาง หรือกดเลือกรูป",
  accept: "image/*",
  multiple: false,
  maxSize: 2000000,
  maxFiles: 1,
  aspectRatio: undefined,
  aspectRatioLabel: "",
  previewUrl: undefined,
  previewUrls: () => [],
  sortable: false,
  removable: false,
  constraint: undefined,
})

/** รูปที่บันทึกไว้แล้วเป็น URL ส่วนรูปที่เพิ่งเลือกเป็น File ตามลำดับที่เห็น */
const emit = defineEmits<{ (e: "update:images", value: (string | File)[]): void }>()

const appToast = useAppToast()
const { errorMessage, handleChange, setErrors } = useField(() => props.name)

const { processImage, toProcessedFile } = useImageUpload()

type ImageItem = { src: string; file: File | null }
const items = shallowRef<ImageItem[]>([])
const fieldId = useId()
const zoneEl = ref<HTMLElement | null>(null)
const previewDialog = ref(false)
const activePreviewIndex = ref(0)
const dragIndex = ref<number | null>(null)
const isDraggingFile = ref(false)
const processingCount = ref(0)
const constraintWarning = ref<string | undefined>(undefined)
const constraintError = ref<string | undefined>(undefined)

// Compute preview aspect ratio from constraint if provided
const previewAspectRatio = computed(() => {
  if (props.constraint) return props.constraint.width / props.constraint.height
  if (props.aspectRatio) return props.aspectRatio
  return 1
})

const normalizedExistingPreviews = computed(() => {
  const urls = props.previewUrls.length ? props.previewUrls : props.previewUrl ? [props.previewUrl] : []
  return urls.filter(Boolean)
})

const shownError = computed(() => errorMessage.value || constraintError.value || "")
const hintText = computed(() => {
  if (props.hint) return props.hint
  const size = `ไฟล์ละไม่เกิน ${formatBytes(props.maxSize)}`
  return props.constraint ? `${size} · ระบบย่อเป็น ${props.constraint.label} ให้อัตโนมัติ` : size
})

const activePreviewItem = computed(() => items.value[activePreviewIndex.value] ?? null)

function formatBytes(bytes: number) {
  if (bytes >= 1000 * 1000) return `${(bytes / (1000 * 1000)).toFixed(1)} MB`
  if (bytes >= 1000) return `${Math.round(bytes / 1000)} KB`
  return `${bytes} B`
}

const revoke = (item: ImageItem) => {
  if (item.file) URL.revokeObjectURL(item.src)
}

watch(
  normalizedExistingPreviews,
  (urls, previous) => {
    if (previous && urls.join("\n") === previous.join("\n")) return
    items.value.forEach(revoke)
    items.value = urls.map((src) => ({ src, file: null }))
  },
  { immediate: true }
)

function setItems(next: ImageItem[]) {
  items.value = next
  const files = next.flatMap((item) => (item.file ? [item.file] : []))
  handleChange(props.multiple ? files : (files[0] ?? null))
  emit("update:images", next.map((item) => item.file ?? item.src))
}

const getImageDimensions = (file: File): Promise<{ width: number; height: number }> =>
  new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file)
    const image = new Image()

    image.onload = () => {
      resolve({ width: image.naturalWidth, height: image.naturalHeight })
      URL.revokeObjectURL(objectUrl)
    }

    image.onerror = () => {
      reject(new Error("invalid-image"))
      URL.revokeObjectURL(objectUrl)
    }

    image.src = objectUrl
  })

const isAspectRatioAllowed = (width: number, height: number) => {
  if (!props.aspectRatio) return true
  const ratio = width / height
  return Math.abs(ratio - props.aspectRatio) <= 0.03
}

function resetNativeInput() {
  // ล้างค่า input เพื่อให้เลือกไฟล์เดิมซ้ำได้ เบราว์เซอร์จะไม่ยิง change ถ้าไฟล์ไม่เปลี่ยน
  const input = zoneEl.value?.querySelector<HTMLInputElement>('input[type="file"]')
  if (input) input.value = ""
}

async function handleFiles(files: File | File[] | FileList | null) {
  const fileArray = Array.isArray(files)
    ? [...files]
    : files instanceof FileList
      ? Array.from(files)
      : files instanceof File
        ? [files]
        : []

  if (!fileArray.length || processingCount.value > 0) return

  try {
    // หลายรูป = ต่อท้ายของเดิม ส่วนช่องรูปเดียว = เปลี่ยนรูป
    const room = props.multiple ? props.maxFiles - items.value.length : 1
    if (room <= 0) {
      appToast.error(`ใส่รูปครบ ${props.maxFiles} รูปแล้ว ลบบางรูปก่อนเพิ่มรูปใหม่`)
      return
    }
    if (fileArray.length > room) {
      appToast.warning(`ใส่ได้สูงสุด ${props.maxFiles} รูป จึงเพิ่มให้เฉพาะ ${room} รูปแรกที่เลือก`)
      fileArray.length = room
    }

    await processFiles(fileArray)
  } finally {
    resetNativeInput()
  }
}

async function processFiles(fileArray: File[]) {
  constraintWarning.value = undefined
  constraintError.value = undefined

  // เก็บผลไว้ก่อน แล้วค่อยใส่เมื่อประมวลผลสำเร็จทุกรูป
  const added: ImageItem[] = []

  if (props.constraint) processingCount.value++

  try {
    for (const file of fileArray) {
      // Skip size check when constraint is provided — processImage handles sizing
      if (!props.constraint && file.size > props.maxSize) {
        appToast.error(`${file.name} มีขนาดใหญ่เกินไป ระบบรองรับไม่เกิน ${formatBytes(props.maxSize)}`)
        continue
      }

      if (props.constraint) {
        // Process via constraint — resize, crop, convert
        const result = await processImage(file, props.constraint)
        if (!result.ok || !result.blob) {
          added.forEach(revoke)
          constraintError.value = result.error ?? "ประมวลผลรูปภาพไม่สำเร็จ"
          setErrors(constraintError.value)
          return
        }
        if (result.warning) {
          constraintWarning.value = result.warning
        }
        added.push({ src: URL.createObjectURL(result.blob), file: toProcessedFile(file, result.blob) })
        continue
      }

      if (props.aspectRatio) {
        try {
          const { width, height } = await getImageDimensions(file)
          if (!isAspectRatioAllowed(width, height)) {
            const ratioLabel = props.aspectRatioLabel || props.aspectRatio.toFixed(2)
            appToast.error(`${file.name} สัดส่วนภาพไม่ถูกต้อง กรุณาใช้สัดส่วน ${ratioLabel}`)
            continue
          }
        } catch {
          appToast.error(`${file.name} ไม่สามารถอ่านขนาดรูปได้ กรุณาเลือกไฟล์ภาพใหม่`)
          continue
        }
      }
      added.push({ src: URL.createObjectURL(file), file })
    }

    if (!added.length) return
    if (!props.multiple) items.value.forEach(revoke)
    setItems(props.multiple ? [...items.value, ...added] : added)
  } finally {
    if (props.constraint) processingCount.value--
  }
}

const onPick = (event: Event) => handleFiles((event.target as HTMLInputElement).files)

function onDrop(e: DragEvent) {
  e.preventDefault()
  isDraggingFile.value = false
  if (dragIndex.value !== null) return
  const files = Array.from(e.dataTransfer?.files || [])
  if (!files.length) return
  handleFiles(files)
}

function onDragOver(e: DragEvent) {
  e.preventDefault()
  isDraggingFile.value = dragIndex.value === null
}

function openPreview(index: number) {
  activePreviewIndex.value = index
  previewDialog.value = true
}

function closePreview() {
  previewDialog.value = false
}

function onPreviewDragStart(index: number) {
  if (!props.sortable || items.value.length <= 1) return
  dragIndex.value = index
}

function moveItem<T>(items: T[], from: number, to: number): T[] {
  const next = [...items]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

function movePreview(from: number, to: number) {
  if (!props.sortable || from === to || to < 0 || to >= items.value.length) return
  setItems(moveItem(items.value, from, to))
}

function onPreviewDrop(index: number) {
  const from = dragIndex.value
  dragIndex.value = null
  if (from !== null) movePreview(from, index)
}

function removePreview(index: number) {
  const removed = items.value[index]
  if (removed) revoke(removed)
  setItems(items.value.filter((_, itemIndex) => itemIndex !== index))
}

const clearDialogOpen = ref(false)
function clearAll() {
  clearDialogOpen.value = false
  items.value.forEach(revoke)
  setItems([])
}

onBeforeUnmount(() => items.value.forEach(revoke))
</script>

<template>
  <div class="rbc-form-field" :data-field="name">
    <label v-if="label" :for="fieldId" class="rbc-form-field__label"><FieldLabel :text="label" /></label>

    <div ref="zoneEl" :class="['upzone', shownError && 'upzone--error', isDraggingFile && 'upzone--over']" @drop="onDrop" @dragover="onDragOver" @dragleave="isDraggingFile = false">
      <span class="upzone__icon" aria-hidden="true"><v-icon icon="mdi-image-plus" size="26" /></span>
      <div class="upzone__text">
        <b>{{ title }}</b>
        <span :id="`${fieldId}-hint`" class="rbc-hint">{{ hintText }}</span>
      </div>
      <span class="rbc-btn upzone__button" aria-hidden="true">
        <template v-if="processingCount > 0"><span class="rbc-spin" />กำลังประมวลผลรูปภาพ...</template>
        <template v-else><v-icon icon="mdi-plus" size="17" />{{ multiple && items.length ? "เพิ่มรูป" : "เลือกรูป" }}</template>
      </span>
      <!-- ช่องเลือกไฟล์จริงโปร่งใสคลุมทั้งกล่อง กดตรงไหนก็เลือกรูปได้ -->
      <input
        :id="fieldId"
        class="upzone__input"
        type="file"
        :accept="accept"
        :multiple="multiple"
        :disabled="processingCount > 0"
        :aria-label="label ? undefined : title"
        :aria-describedby="shownError ? `${fieldId}-error` : `${fieldId}-hint`"
        :aria-invalid="Boolean(shownError) || undefined"
        @change="onPick"
      >
    </div>
    <span class="rbc-sr" role="status">{{ processingCount > 0 ? "กำลังประมวลผลรูปภาพ..." : "" }}</span>

    <div v-if="shownError" :id="`${fieldId}-error`" class="rbc-errmsg" role="alert"><v-icon icon="mdi-alert-circle-outline" size="16" /><span>{{ shownError }}</span></div>
    <div v-else-if="constraintWarning && processingCount === 0" class="image-warning" role="status"><v-icon icon="mdi-alert-outline" size="16" /><span>{{ constraintWarning }}</span></div>

    <div v-if="items.length" :class="['imgs', processingCount > 0 && 'imgs--busy']">
      <div
        v-for="(item, i) in items"
        :key="item.src"
        :class="['imgc', dragIndex === i && 'imgc--dragging']"
        :draggable="sortable && items.length > 1"
        @dragstart="onPreviewDragStart(i)"
        @dragend="dragIndex = null"
        @dragover.prevent.stop
        @drop.prevent.stop="onPreviewDrop(i)"
      >
        <button type="button" class="imgc__view" :aria-label="`ดูรูปที่ ${i + 1}`" @click="openPreview(i)">
          <span :class="['rbc-vf', (i > 0 || !sortable) && 'imgc__plain']" :style="{ aspectRatio: String(previewAspectRatio) }"><img :src="item.src" alt="" draggable="false"></span>
        </button>
        <button v-if="removable" type="button" class="imgc__remove" :aria-label="`ลบรูปที่ ${i + 1}`" @click.stop="removePreview(i)"><span><v-icon icon="mdi-close" size="16" /></span></button>
        <div v-if="sortable" class="imgc__order">
          <button type="button" :disabled="i === 0" :aria-label="`เลื่อนรูปที่ ${i + 1} ไปก่อนหน้า`" @click="movePreview(i, i - 1)"><v-icon icon="mdi-chevron-left" size="18" /></button>
          <span :class="['rbc-num', i === 0 && 'imgc__cover']">{{ i === 0 ? "รูปปก" : i + 1 }}</span>
          <button type="button" :disabled="i === items.length - 1" :aria-label="`เลื่อนรูปที่ ${i + 1} ไปถัดไป`" @click="movePreview(i, i + 1)"><v-icon icon="mdi-chevron-right" size="18" /></button>
        </div>
      </div>
    </div>

    <button v-if="multiple && removable && items.length > 1" type="button" class="rbc-link imgs__clear" :disabled="processingCount > 0" @click="clearDialogOpen = true">ลบรูปทั้งหมด</button>

    <ConfirmDialog
      :model-value="clearDialogOpen"
      title="ลบรูปทั้งหมด?"
      :text="`รูปทั้ง ${items.length} รูปจะถูกเอาออก รูปที่เคยบันทึกไว้จะหายจริงเมื่อกดบันทึก`"
      confirm-label="ลบรูปทั้งหมด"
      @confirm="clearAll"
      @cancel="clearDialogOpen = false"
    />
    <UiDialog :model-value="previewDialog" title="ดูรูปภาพ" :width="860" @close="closePreview">
      <div class="image-stage"><img v-if="activePreviewItem" :src="activePreviewItem.src" alt="รูปภาพที่เลือก"></div>
    </UiDialog>
  </div>
</template>

<style scoped>
.upzone {
  position: relative; display: flex; gap: 14px; align-items: center; padding: 18px; cursor: pointer;
  border: 1.5px dashed var(--rbc-line-strong); border-radius: var(--rbc-r-md); background: var(--rbc-surface-2);
}
.upzone:hover, .upzone--over { border-color: var(--rbc-accent); }
.upzone--over { background: var(--rbc-accent-tint); }
.upzone--error { border-color: var(--rbc-danger); }
.upzone:focus-within { outline: 2px solid var(--rbc-focus); outline-offset: 2px; }
.upzone__icon { width: 52px; height: 52px; flex: none; display: grid; place-items: center; border-radius: var(--rbc-r-md); background: var(--rbc-surface-3); color: var(--rbc-ink-2); }
.upzone__text { flex: 1; min-width: 0; }
.upzone__text b { display: block; font-weight: 600; }
.upzone__button { flex: none; }
.upzone:hover .upzone__button { background: var(--rbc-surface-3); }
.upzone__input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
.upzone__input:disabled { cursor: progress; }
.image-warning { display: flex; gap: 6px; font-size: 12.5px; line-height: 1.5; color: var(--rbc-warn-text); }
.imgs { display: grid; grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: 10px; margin-top: 6px; }
.imgs__clear { justify-self: start; margin-top: 4px; }
.imgs--busy { opacity: .5; pointer-events: none; }
.imgc { position: relative; min-width: 0; }
.imgc[draggable="true"] { cursor: grab; }
.imgc--dragging { opacity: .45; }
.imgc__view { display: block; width: 100%; padding: 0; border: 0; background: none; cursor: zoom-in; border-radius: var(--rbc-r-xs); }
.imgc__view .rbc-vf { width: 100%; }
.imgc__plain::after { display: none; }
.imgc__remove { position: absolute; top: 0; right: 0; width: 36px; height: 36px; padding: 0; border: 0; background: none; display: grid; place-items: center; cursor: pointer; }
.imgc__remove span { width: 28px; height: 28px; border-radius: 50%; display: grid; place-items: center; background: rgba(23, 19, 15, .72); color: #fff; }
.imgc__remove:hover span { background: var(--rbc-danger); color: var(--rbc-on-danger); }
.imgc__order { display: flex; align-items: center; justify-content: space-between; margin-top: 4px; font-size: 12.5px; font-weight: 500; color: var(--rbc-ink-2); }
.imgc__order button { width: 28px; height: 28px; padding: 0; border: 0; background: none; border-radius: var(--rbc-r-sm); display: grid; place-items: center; color: var(--rbc-ink-2); cursor: pointer; }
.imgc__order button:hover:not(:disabled) { background: var(--rbc-surface-3); }
.imgc__order button:disabled { opacity: .35; cursor: default; }
.imgc__cover { color: var(--rbc-accent-text); font-weight: 600; }
.image-stage { display: grid; place-items: center; min-height: 280px; background: var(--rbc-photo-bg); border-radius: var(--rbc-r-md); overflow: hidden; }
.image-stage img { max-width: 100%; max-height: 70vh; object-fit: contain; display: block; }

@media (max-width: 720px) {
  .upzone { flex-direction: column; align-items: stretch; text-align: center; padding: 16px; }
  .upzone__icon { display: none; }
  .imgs { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .imgc__remove, .imgc__order button { width: 44px; height: 44px; }
  .imgc__order { margin-top: 0; }
  .imgc__order > span { position: absolute; left: 4px; top: 4px; padding: 0 6px; border-radius: 4px; font-size: 12px; background: rgba(23, 19, 15, .72); color: #fff; }
}
</style>
