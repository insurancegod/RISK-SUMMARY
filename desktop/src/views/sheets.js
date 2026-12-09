// The five generic data tabs: pricing, schedule, auto, losses, named insureds.

import { state } from '../core/state.js';
import { $, esc } from '../core/utils.js';
import { tableHtml } from './table.js';

export const SHEETS = { pricing: 'Pricing', schedule: 'Schedule of underlying', auto: 'Auto schedule', losses: 'Loss history detail', named: 'Named insureds' };

export function renderSheet(k) {
  const S = state.S;
  const extra = k === 'auto' ? '<button class="btn small primary" data-act="autoApply">Apply counts by class to Re-rate</button>' : '';
  const note = k === 'auto' ? '<p class="note">The Class column feeds the Re-rate auto fleet count. Use the same class names as the Re-rate sheet (Light, Medium, Heavy, X-Heavy, or your own).</p>' : '';
  $('#main').innerHTML = '<div class="card"><div class="card-h gray"><span class="title">' + esc(SHEETS[k]) + '</span></div><div class="card-b">' + tableHtml(S.sheets[k], 'sheets.' + k, extra) + note + '</div></div>';
}
