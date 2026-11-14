<script setup lang="ts">
import { ref, computed } from 'vue'
import { X, ArrowRight, Check } from 'lucide-vue-next'

export type TrialContext = 'general' | 'share' | 'transit' | 'save-group' | 'pricing'

const props = defineProps<{
  show: boolean
  context: TrialContext
  trialActive: boolean
  trialEmail?: string
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'activate-trial', payload: { email: string; teamName: string }): void
  (e: 'reset-trial'): void
}>()

const email = ref(props.trialEmail || '')
const teamName = ref('')
const errorMsg = ref('')

const contextHeadline = computed(() => {
  if (props.trialActive) return 'EquiMeet Pro Trial is active'
  switch (props.context) {
    case 'share':
      return 'Share top meetup spots & collect group votes'
    case 'transit':
      return 'Unlock multi-modal transit, cycling & live traffic ETAs'
    case 'save-group':
      return 'Save recurring groups & unlimited attendee presets'
    case 'pricing':
      return 'Simple pricing for groups and distributed teams'
    default:
      return 'Start your 14-day free trial'
  }
})

const contextSubhead = computed(() => {
  if (props.trialActive) {
    return 'You have 14 days of full Pro access—group voting links, saved presets, and multi-mode shortlist sharing are unlocked.'
  }
  switch (props.context) {
    case 'share':
      return 'Generate a single vote link with per-person commute times so everyone agrees on the venue in 30 seconds.'
    case 'transit':
      return 'Mix drivers, train riders, and cyclists in one optimization run so nobody gets stranded.'
    case 'save-group':
      return 'Keep your Berlin team, client roster, or family addresses one click away for every meetup.'
    default:
      return 'Find venues where every attendee travels fairly—built for teams, offsites, and busy groups.'
  }
})

const submitTrial = () => {
  const trimmed = email.value.trim()
  if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    errorMsg.value = 'Enter a valid email address to start your trial.'
    return
  }
  errorMsg.value = ''
  emit('activate-trial', { email: trimmed, teamName: teamName.value.trim() })
}
</script>

<template>
  <div
    v-if="show"
    class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fadeIn"
    @click.self="emit('close')"
  >
    <div
      class="w-full max-w-2xl bg-zinc-950 border border-white/10 rounded-xl shadow-2xl overflow-hidden text-zinc-100"
      role="dialog"
      aria-modal="true"
    >
      <!-- Header -->
      <div class="px-6 py-5 border-b border-white/[0.08] flex items-start justify-between gap-4">
        <div>
          <p class="text-xs font-medium text-zinc-400">
            EquiMeet Pro · 14-day free trial
          </p>
          <h2 class="mt-1 text-xl font-display font-semibold tracking-tight text-white">
            {{ contextHeadline }}
          </h2>
          <p class="mt-1.5 text-sm text-zinc-400 leading-relaxed max-w-xl">
            {{ contextSubhead }}
          </p>
        </div>

        <button
          type="button"
          @click="emit('close')"
          class="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-900 transition-colors shrink-0"
          aria-label="Close modal"
        >
          <X class="w-4 h-4" />
        </button>
      </div>

      <!-- Plan Comparison Table (Concrete Limits) -->
      <div class="px-6 py-5 border-b border-white/[0.08] bg-zinc-900/40">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div class="p-4 rounded-lg border border-white/[0.07] bg-zinc-950/60">
            <div class="flex items-baseline justify-between">
              <span class="text-sm font-semibold text-zinc-200">Starter</span>
              <span class="text-sm font-mono tabular-nums text-zinc-400">$0 / mo</span>
            </div>
            <p class="text-xs text-zinc-500 mt-0.5">For occasional 2–3 person meetups</p>
            <dl class="mt-3 space-y-1.5 text-xs text-zinc-400">
              <div class="flex justify-between">
                <dt>Attendees per search</dt>
                <dd class="font-mono tabular-nums text-zinc-200">Up to 3</dd>
              </div>
              <div class="flex justify-between">
                <dt>Travel modes</dt>
                <dd class="font-mono text-zinc-200">Air · Road · Drive</dd>
              </div>
              <div class="flex justify-between">
                <dt>Saved groups &amp; vote links</dt>
                <dd class="font-mono text-zinc-500">None</dd>
              </div>
            </dl>
          </div>

          <div class="p-4 rounded-lg border border-white/20 bg-zinc-900/90">
            <div class="flex items-baseline justify-between">
              <span class="text-sm font-semibold text-white">Pro Team</span>
              <span class="text-sm font-mono tabular-nums text-white">$12 / mo</span>
            </div>
            <p class="text-xs text-zinc-400 mt-0.5">For scaling teams &amp; frequent organizers</p>
            <dl class="mt-3 space-y-1.5 text-xs text-zinc-300">
              <div class="flex justify-between">
                <dt>Attendees per search</dt>
                <dd class="font-mono tabular-nums text-white">Unlimited</dd>
              </div>
              <div class="flex justify-between">
                <dt>Travel modes</dt>
                <dd class="font-mono text-white">Drive · Transit · Bike</dd>
              </div>
              <div class="flex justify-between">
                <dt>Shareable shortlist &amp; saved groups</dt>
                <dd class="font-mono text-emerald-400">Included</dd>
              </div>
            </dl>
          </div>
        </div>
      </div>

      <!-- Action Area -->
      <div v-if="trialActive" class="px-6 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div class="flex items-start gap-3">
          <div class="w-7 h-7 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0 mt-0.5">
            <Check class="w-4 h-4 text-emerald-400" />
          </div>
          <div class="text-xs">
            <div class="font-semibold text-zinc-100">
              Active for {{ trialEmail || 'your workspace' }}
            </div>
            <div class="text-zinc-400 mt-0.5">
              14 days remaining · You can now copy shareable meetup polls and save attendee groups.
            </div>
          </div>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <button
            type="button"
            @click="emit('reset-trial')"
            class="px-3 py-2 text-xs font-medium text-zinc-400 hover:text-zinc-200 transition-colors"
          >
            End preview
          </button>
          <button
            type="button"
            @click="emit('close')"
            class="px-4 py-2 rounded-lg bg-white text-zinc-950 hover:bg-zinc-200 text-xs font-semibold transition-colors"
          >
            Back to workspace
          </button>
        </div>
      </div>

      <form v-else @submit.prevent="submitTrial" class="px-6 py-5 space-y-4">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label for="trial-email" class="block text-xs font-medium text-zinc-300 mb-1.5">
              Work or personal email
            </label>
            <input
              id="trial-email"
              v-model="email"
              type="email"
              required
              placeholder="alex@company.com"
              class="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-white/10 focus:border-white/40 focus:outline-none text-sm text-white placeholder-zinc-500"
            />
          </div>
          <div>
            <label for="trial-team" class="block text-xs font-medium text-zinc-300 mb-1.5">
              Group or team name <span class="text-zinc-500 font-normal">(optional)</span>
            </label>
            <input
              id="trial-team"
              v-model="teamName"
              type="text"
              placeholder="Berlin Product Team"
              class="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-white/10 focus:border-white/40 focus:outline-none text-sm text-white placeholder-zinc-500"
            />
          </div>
        </div>

        <p v-if="errorMsg" class="text-xs text-rose-400">
          {{ errorMsg }}
        </p>

        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          <p class="text-xs text-zinc-500">
            No credit card required · Full Pro access for 14 days
          </p>
          <button
            type="submit"
            class="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-white text-zinc-950 hover:bg-zinc-200 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <span>Start 14-day free trial</span>
            <ArrowRight class="w-3.5 h-3.5" />
          </button>
        </div>
      </form>
    </div>
  </div>
</template>
