<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import {
  defaultAiProviders,
  useCopyOrDownloadAsMarkdownButtons,
  type MarkdownAiProvider,
} from 'vitepress-plugin-llms/vitepress-components'
import iconChatGPT from '../icons/chatgpt.svg?raw'
import iconCheck from '../icons/check.svg?raw'
import iconChevron from '../icons/chevron.svg?raw'
import iconClaude from '../icons/claude.svg?raw'
import iconCopy from '../icons/copy.svg?raw'
import iconDownload from '../icons/download.svg?raw'
import iconExternal from '../icons/external.svg?raw'
import iconMarkdown from '../icons/markdown.svg?raw'

const EGrok: MarkdownAiProvider = {
  name: 'Grok',
  url: 'https://grok.com/?q=',
}

const EGrokIcon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="M3 3h7.2l3.3 6.4L18.9 3H21l-6.4 9.2L21 21h-7.2l-3.4-6.5L5.1 21H3l6.5-9.2L3 3z"/></svg>`

const isOpen = ref(false)
const dropdownContainer = ref<HTMLElement | undefined>()

const {
  aiProviders,
  copied,
  copyAsMarkdown,
  downloadMarkdown,
  downloaded,
  openInAI,
  viewAsMarkdown,
} = useCopyOrDownloadAsMarkdownButtons({
  aiProviders: [EGrok, ...defaultAiProviders],
})

const EProviderIcons: Record<string, string> = {
  Grok: EGrokIcon,
  ChatGPT: iconChatGPT,
  Claude: iconClaude,
}
const actions = aiProviders.map((provider) => ({
  label: 'Open in ' + provider.name,
  icon: EProviderIcons[provider.name] ?? iconExternal,
  run: () => openInAI(provider),
}))
actions.splice(1, 0, { label: 'View as Markdown', icon: iconMarkdown, run: viewAsMarkdown })

async function copyPage(): Promise<void> {
  await copyAsMarkdown()
  isOpen.value = false
}

function handleClickOutside(event: MouseEvent): void {
  if (dropdownContainer.value && !dropdownContainer.value.contains(event.target as Node)) {
    isOpen.value = false
  }
}

onMounted(() => document.addEventListener('click', handleClickOutside))
onUnmounted(() => document.removeEventListener('click', handleClickOutside))
</script>

<template>
  <div class="markdown-copy-buttons">
    <div class="markdown-copy-buttons-inner">
      <div class="dropdown-container" ref="dropdownContainer" @keydown.esc="isOpen = false">
        <div class="dropdown-trigger">
          <button class="copy-page" @click="copyPage">
            <span v-html="copied ? iconCheck : iconCopy" class="icon"></span>
            <span class="label">
              {{ copied ? 'Copied' : 'Copy page' }}
            </span>
          </button>
          <span class="divider"></span>
          <button
            class="chevron-wrapper"
            aria-label="Page actions"
            :aria-expanded="isOpen"
            @click.stop="isOpen = !isOpen">
            <span v-html="iconChevron" class="icon chevron" :class="{ open: isOpen }"></span>
          </button>
        </div>
        <Transition name="menu">
          <div v-if="isOpen" class="dropdown-menu" @click="isOpen = false">
            <button
              v-for="action in actions"
              :key="action.label"
              class="dropdown-item"
              @click="action.run">
              <span v-html="action.icon" class="icon"></span>
              {{ action.label }}
              <span v-html="iconExternal" class="icon external"></span>
            </button>
          </div>
        </Transition>
      </div>
      <button class="download-btn" aria-label="Download as Markdown" @click="downloadMarkdown">
        <span v-html="downloaded ? iconCheck : iconDownload" class="icon"></span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.markdown-copy-buttons {
  width: 100%;
  display: flex;
  margin-bottom: 16px;
}

.markdown-copy-buttons-inner {
  margin: 16px 0;
  display: flex;
  gap: 8px;
  position: relative;
}

.dropdown-container {
  position: relative;
}

.dropdown-trigger {
  display: flex;
  align-items: stretch;
  background: transparent;
  border: 1px solid var(--vp-c-divider);
  border-radius: 6px;
  color: var(--vp-c-text-1);
  font-size: 14px;
  padding: 0;
  overflow: hidden;
}

.copy-page,
.chevron-wrapper,
.dropdown-item,
.download-btn {
  display: flex;
  align-items: center;
  cursor: pointer;
  background: transparent;
  border: none;
}

.copy-page {
  gap: 8px;
  padding: 8px 16px;
  white-space: nowrap;
}

.divider {
  width: 1px;
  height: 25px;
  align-self: center;
  background: var(--vp-c-divider);
  opacity: 0.6;
}

.chevron-wrapper {
  justify-content: center;
  padding: 0 12px;
}

.dropdown-menu {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  min-width: 240px;
  background: var(--vp-c-bg-elv);
  border: 1px solid var(--vp-c-divider);
  border-radius: 8px;
  overflow: hidden;
  z-index: 100;
}

.menu-enter-from,
.menu-leave-to {
  opacity: 0;
  transform: translateY(-6px) scale(0.96);
  pointer-events: none;
}

.dropdown-item {
  position: relative;
  width: 100%;
  gap: 10px;
  padding: 10px 16px;
  color: var(--vp-c-text-1);
  font-size: 14px;
  text-align: left;
}

.dropdown-item .icon.external {
  margin-left: auto;
  opacity: 0.6;
}

.download-btn {
  padding: 8px 12px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 6px;
  color: var(--vp-c-text-1);
}

.icon {
  width: 18px;
  height: 18px;
}

.chevron.open {
  transform: rotate(180deg);
}

.dropdown-item:hover .icon.external {
  opacity: 1;
  transform: translateX(2px);
}

@media (prefers-reduced-motion: no-preference) {
  .menu-enter-active,
  .menu-leave-active {
    transition:
      opacity 0.18s cubic-bezier(0.4, 0, 0.2, 1),
      transform 0.18s cubic-bezier(0.4, 0, 0.2, 1);
    transform-origin: top;
  }

  .copy-page:hover,
  .chevron-wrapper:hover,
  .download-btn:hover {
    background: var(--vp-c-bg-soft);
  }

  .dropdown-trigger,
  .copy-page,
  .chevron-wrapper,
  .dropdown-item,
  .dropdown-item .icon.external,
  .download-btn {
    transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
  }

  .dropdown-trigger:hover,
  .download-btn:hover {
    border-color: var(--vp-c-text-1);
  }

  .dropdown-item::before {
    content: '';
    position: absolute;
    left: 0;
    top: 0;
    width: 0;
    height: 100%;
    background: var(--vp-c-text-1);
    transition: width 0.2s cubic-bezier(0.4, 0, 0.2, 1);
  }

  .dropdown-item:hover {
    padding-left: 20px;
  }

  .dropdown-item:hover::before {
    width: 3px;
  }

  .chevron {
    transition: transform 0.25s cubic-bezier(0.4, 0, 0.2, 1);
  }
}
</style>
