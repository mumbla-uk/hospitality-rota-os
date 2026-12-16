import React, { useState, useEffect } from 'react';
import {
  Sparkles,
  X,
  Send,
  Check,
  Wand2,
  SlidersHorizontal,
  KeyRound
} from 'lucide-react';
import { supabase } from './supabase';

const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const WEEKEND_PEAK_DAYS = new Set(['thu', 'fri', 'sat', 'sun']);
const MIDWEEK_DAYS = new Set(['mon', 'tue', 'wed']);

function toMinutes(timeStr) {
  if (!timeStr) return null;
  const [h, m] = timeStr.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

function shiftDurationHours(startStr, endStr) {
  const s = toMinutes(startStr);
  let e = toMinutes(endStr);
  if (s === null || e === null) return 0;
  if (e <= s) e += 24 * 60;
  return Math.round(((e - s) / 60) * 100) / 100;
}

const format12Hour = (timeStr) => {
  if (!timeStr) return '';
  const [hStr, mStr] = timeStr.split(':');
  let h = parseInt(hStr, 10);
  const ampm = h >= 12 ? 'pm' : 'am';
  h = h % 12 || 12;
  return `${h}${mStr !== '00' ? `:${mStr}` : ''}${ampm}`;
};

function minsTo12Hour(totalMins) {
  const wrapped = ((totalMins % (24 * 60)) + 24 * 60) % (24 * 60);
  const h24 = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  const ampm = h24 >= 12 ? 'pm' : 'am';
  const h12 = h24 % 12 || 12;
  return `${h12}${m > 0 ? `:${String(m).padStart(2, '0')}` : ''}${ampm}`;
}

function getPreviousIsoWeekId(currentViewWeek) {
  const prevMon = new Date(
    currentViewWeek.monDate.getFullYear(),
    currentViewWeek.monDate.getMonth(),
    currentViewWeek.monDate.getDate() - 7
  );
  const target = new Date(prevMon.getFullYear(), prevMon.getMonth(), prevMon.getDate());
  const dayNr = (target.getDay() + 6) % 7;
  target.setDate(target.getDate() - dayNr + 3);
  const firstThursday = target.valueOf();
  target.setMonth(0, 1);
  if (target.getDay() !== 4) target.setMonth(0, 1 + ((4 - target.getDay()) + 7) % 7);
  const weekNum = 1 + Math.ceil((firstThursday - target) / 604800000);
  const year = new Date(firstThursday).getFullYear();
  return `${year}-W${String(weekNum).padStart(2, '0')}`;
}

function isWorkedShift(sh) {
  return Boolean(sh && !sh.isOff && !sh.isPaidHoliday && !sh.isUnpaidLeave && !sh.isSsp && sh.start && sh.end);
}

function classifyShiftRhythm(startStr, endStr) {
  const s = toMinutes(startStr);
  let e = toMinutes(endStr);
  if (s === null || e === null) return 'SWING';
  if (e <= s) e += 24 * 60;
  if (s <= 11 * 60 + 30 && e <= 19 * 60) return 'OPEN';
  if (e >= 23 * 60) return 'CLOSE';
  return 'SWING';
}

export function isShiftWithinAvailability(member, dayKey, startStr, endStr) {
  const dayAvail = member?.availability?.[dayKey];

  if (!dayAvail || dayAvail === 'FULL' || dayAvail?.type === 'ALL_DAY') {
    return { ok: true };
  }
  if (dayAvail === 'NONE' || dayAvail?.type === 'OFF') {
    return { ok: false, reason: `Marked OFF on ${dayKey.toUpperCase()}` };
  }
  if (dayAvail === 'AM') {
    const [sH] = (startStr || '12:00').split(':').map(Number);
    return sH < 13 ? { ok: true } : { ok: false, reason: 'AM only' };
  }
  if (dayAvail === 'PM') {
    const [sH] = (startStr || '12:00').split(':').map(Number);
    return sH >= 12 ? { ok: true } : { ok: false, reason: 'PM only' };
  }

  if (dayAvail?.type === 'WINDOW' && dayAvail.start && dayAvail.end) {
    const shiftStart = toMinutes(startStr);
    let shiftEnd = toMinutes(endStr);
    const winStart = toMinutes(dayAvail.start);
    let winEnd = toMinutes(dayAvail.end);

    if (shiftStart === null || shiftEnd === null || winStart === null || winEnd === null) {
      return { ok: false, reason: 'Invalid time' };
    }
    if (shiftEnd <= shiftStart) shiftEnd += 24 * 60;
    if (winEnd <= winStart) winEnd += 24 * 60;

    if (shiftStart >= winStart && shiftEnd <= winEnd) {
      return { ok: true };
    }
    return { ok: false, reason: `Outside ${dayAvail.start}–${dayAvail.end}` };
  }

  return { ok: true };
}

function isShiftWithinOpeningBounds(shiftRules, dayKey, startStr, endStr) {
  if (!shiftRules?.enforceOpeningBounds) return true;
  const bounds = shiftRules?.openingHours?.[dayKey];
  if (!bounds?.open || !bounds?.close) return true;

  const s = toMinutes(startStr);
  let e = toMinutes(endStr);
  const openM = toMinutes(bounds.open);
  let closeM = toMinutes(bounds.close);
  if (s === null || e === null || openM === null || closeM === null) return true;

  if (e <= s) e += 24 * 60;
  if (closeM <= openM) closeM += 24 * 60;

  return s >= openM && e <= closeM;
}

// Checks turnaround rest both within the week AND across the Sunday -> Monday boundary
function hasEnoughRestBeforeDay(memberShifts, prevWeekShifts, dayIndex, candidateStartStr, minRestHours = 11) {
  const prevShift =
    dayIndex === 0
      ? prevWeekShifts?.sun
      : memberShifts?.[DAY_KEYS[dayIndex - 1]];

  if (!isWorkedShift(prevShift)) return true;

  const prevStart = toMinutes(prevShift.start);
  let prevEnd = toMinutes(prevShift.end);
  if (prevStart === null || prevEnd === null) return true;
  if (prevEnd <= prevStart) prevEnd += 24 * 60;

  const nextStart = toMinutes(candidateStartStr);
  if (nextStart === null) return true;

  const nextStartAbsolute = 24 * 60 + nextStart;
  const restMinutes = nextStartAbsolute - prevEnd;
  return restMinutes >= minRestHours * 60;
}

// Counts consecutive working days across [prevWeek Mon..Sun] + [currentWeek Mon..Sun] if dayIndex is worked
function wouldExceedConsecutiveDays(memberShifts, prevWeekShifts, dayIndex, maxConsecutiveDays = 6) {
  const timeline = [
    ...DAY_KEYS.map((dk) => isWorkedShift(prevWeekShifts?.[dk])),
    ...DAY_KEYS.map((dk, idx) => (idx === dayIndex ? true : isWorkedShift(memberShifts?.[dk])))
  ];

  let streak = 0;
  for (const worked of timeline) {
    if (worked) {
      streak += 1;
      if (streak > maxConsecutiveDays) return true;
    } else {
      streak = 0;
    }
  }
  return false;
}

// Extracts category affinity, day affinity, and undesirable late-close / Sunday counts from past rotas
function buildHistoricalAffinityAndFairness(pastRotas) {
  const stats = {};

  (pastRotas || []).forEach((rota) => {
    (rota.staff || []).forEach((m) => {
      if (!stats[m.id]) {
        stats[m.id] = { categories: {}, days: {}, lateCloses: 0, sundays: 0 };
      }
      DAY_KEYS.forEach((dk) => {
        const sh = m.shifts?.[dk];
        if (isWorkedShift(sh)) {
          stats[m.id].days[dk] = (stats[m.id].days[dk] || 0) + 1;
          const catKey = sh.categoryId || 'DEFAULT';
          stats[m.id].categories[catKey] = (stats[m.id].categories[catKey] || 0) + 1;
          if (dk === 'sun') stats[m.id].sundays += 1;
          if (classifyShiftRhythm(sh.start, sh.end) === 'CLOSE') {
            stats[m.id].lateCloses += 1;
          }
        }
      });
    });
  });

  return stats;
}

function isKeyholderRequiredForSlot(slot, catLabel, isEarliestOrLatest) {
  const combined = `${slot?.label || ''} ${catLabel || ''}`.toLowerCase();
  if (
    combined.includes('open') ||
    combined.includes('close') ||
    combined.includes('supervisor') ||
    combined.includes('manager') ||
    combined.includes('key')
  ) {
    return true;
  }
  return isEarliestOrLatest;
}

// Audits 15-minute coverage buckets from venue open to close and checks Trainee pairing
function runDailyCoverageAndSkillAudit(dayKey, dayLabel, dayStaffRows, shiftRules) {
  const warnings = [];
  const activeToday = dayStaffRows.filter((m) => isWorkedShift(m.shifts?.[dayKey]));
  if (activeToday.length === 0) return warnings;

  // 1. Trainee solo / unpaired check
  const traineeCount = activeToday.filter((m) => (m.skillTier || 'standard') === 'trainee').length;
  const anchorCount = activeToday.filter(
    (m) => m.isKeyholder || (m.skillTier || 'standard') === 'senior'
  ).length;

  if (traineeCount > 0 && anchorCount === 0 && activeToday.length === traineeCount) {
    warnings.push(
      `⚠️ ${dayLabel}: ${traineeCount} Trainee(s) scheduled with no Senior or Keyholder anchor on duty.`
    );
  }

  // 2. 15-minute coverage timeline audit against venue opening hours
  const bounds = shiftRules?.openingHours?.[dayKey];
  if (bounds?.open && bounds?.close) {
    const openM = toMinutes(bounds.open);
    let closeM = toMinutes(bounds.close);
    if (openM !== null && closeM !== null) {
      if (closeM <= openM) closeM += 24 * 60;

      const intervals = activeToday.map((m) => {
        const sh = m.shifts[dayKey];
        const s = toMinutes(sh.start);
        let e = toMinutes(sh.end);
        if (e <= s) e += 24 * 60;
        return { s, e, isKeyholder: Boolean(m.isKeyholder) };
      });

      let gapStart = null;
      for (let t = openM; t < closeM; t += 15) {
        const covered = intervals.some((iv) => t >= iv.s && t < iv.e);
        if (!covered && gapStart === null) {
          gapStart = t;
        } else if (covered && gapStart !== null) {
          warnings.push(
            `⚠️ ${dayLabel}: unstaffed coverage gap between ${minsTo12Hour(gapStart)} and ${minsTo12Hour(t)}.`
          );
          gapStart = null;
        }
      }
      if (gapStart !== null) {
        warnings.push(
          `⚠️ ${dayLabel}: unstaffed coverage gap from ${minsTo12Hour(gapStart)} until close (${minsTo12Hour(closeM)}).`
        );
      }
    }
  }

  return warnings;
}

function generateHospitalityDraftRota({
  staff,
  currentViewWeek,
  categories,
  presetsByDay,
  holidayRequests,
  lockedDates,
  pastRotas,
  prevWeekRota,
  grossSales,
  targetLabourPct,
  rules
}) {
  const {
    maxShiftsPerWeek = 5,
    maxConsecutiveDays = 6,
    minShiftHours = 4,
    maxShiftHours = 12,
    minRestHours = 11,
    fullTimeThresholdHours = 32,
    maxFullTimePeakDays = 3,
    preferConsecutiveDaysOff = true,
    enforceOpeningBounds = false,
    openingHours = {}
  } = rules || {};

  const history = buildHistoricalAffinityAndFairness(pastRotas);
  const prevWeekShiftsByStaff = Object.fromEntries(
    (prevWeekRota?.staff || []).map((ps) => [ps.id, ps.shifts || {}])
  );
  const categoryNameMap = Object.fromEntries((categories || []).map((c) => [c.id, c.label]));
  const notes = [];

  const candidateStaff = staff.map((m) => ({
    ...m,
    shifts: Object.fromEntries(DAY_KEYS.map((dk) => [dk, { isOff: true }]))
  }));

  const tracker = Object.fromEntries(
    candidateStaff.map((m) => {
      const targetHrs = Number(m.targetWeeklyHours) || 35;
      const isFullTime = !m.isCoverOnly && (m.isSalaried || targetHrs >= fullTimeThresholdHours);
      return [
        m.id,
        {
          assignedHours: 0,
          shiftsCount: 0,
          midweekShifts: 0,
          thuSunShifts: 0,
          weekLateCloses: 0,
          rhythmCounts: { OPEN: 0, CLOSE: 0, SWING: 0 },
          isFullTime,
          targetHrs
        }
      ];
    })
  );

  const hasAnyPresets =
    DAY_KEYS.some((dk) => (presetsByDay?.[dk]?.length || 0) > 0) ||
    (presetsByDay?.default?.length || 0) > 0;

  if (!hasAnyPresets) {
    notes.push(
      'No day presets configured yet. Add presets under Settings → Presets (e.g. Opens, Closes, Swings) so the AI knows exact shift slots per day.'
    );
  }

  DAY_KEYS.forEach((dayKey, dayIdx) => {
    const dayInfo = currentViewWeek.daysArray[dayIdx];
    const isLocked = lockedDates.some((l) => l.date === dayInfo?.isoDate);

    if (isLocked) {
      notes.push(`${dayInfo.label} (${dayInfo.isoDate}) is locked — skipped.`);
      return;
    }

    const daySpecificPresets = presetsByDay?.[dayKey] || [];
    const slotList = (daySpecificPresets.length > 0 ? daySpecificPresets : presetsByDay?.default || [])
      .filter((p) => p && p.start && p.end && !p.isOff && !p.isPaidHoliday && !p.isUnpaidLeave && !p.isSsp);

    if (slotList.length === 0) return;

    const orderedSlots = [...slotList].sort((a, b) => (toMinutes(a.start) || 0) - (toMinutes(b.start) || 0));
    const dayKeyholdersAssigned = new Set();
    const daySeniorsAssigned = new Set();
    let dayTraineesAssigned = 0;

    orderedSlots.forEach((slot, slotIdx) => {
      const slotHours = shiftDurationHours(slot.start, slot.end);
      if (slotHours <= 0) return;

      const catId = slot.categoryId || 'DEFAULT';
      const catLabel = categoryNameMap[catId] || slot.label || 'Shift';

      if (slotHours < Number(minShiftHours)) {
        notes.push(
          `${dayInfo.label} [${catLabel} ${format12Hour(slot.start)}–${format12Hour(slot.end)}]: skipped (${slotHours}h is shorter than venue min ${minShiftHours}h).`
        );
        return;
      }
      if (slotHours > Number(maxShiftHours)) {
        notes.push(
          `${dayInfo.label} [${catLabel} ${format12Hour(slot.start)}–${format12Hour(slot.end)}]: skipped (${slotHours}h exceeds venue max ${maxShiftHours}h).`
        );
        return;
      }
      if (!isShiftWithinOpeningBounds({ enforceOpeningBounds, openingHours }, dayKey, slot.start, slot.end)) {
        notes.push(
          `${dayInfo.label} [${catLabel} ${format12Hour(slot.start)}–${format12Hour(slot.end)}]: outside venue opening hours.`
        );
        return;
      }

      const isPeakDay = WEEKEND_PEAK_DAYS.has(dayKey);
      const isMidweekDay = MIDWEEK_DAYS.has(dayKey);
      const slotRhythm = classifyShiftRhythm(slot.start, slot.end);
      const isEarliestOrLatest = slotIdx === 0 || slotIdx === orderedSlots.length - 1;
      const needsKeyholder =
        dayKeyholdersAssigned.size === 0 &&
        isKeyholderRequiredForSlot(slot, catLabel, isEarliestOrLatest);
      const needsPeakSeniorAnchor =
        isPeakDay && daySeniorsAssigned.size === 0 && dayKeyholdersAssigned.size === 0;

      const eligibleCandidates = candidateStaff
        .filter((m) => !m.isCoverOnly)
        .filter((m) => {
          if (!m.shifts[dayKey]?.isOff) return false;

          const quals = Array.isArray(m.qualifiedCategories) ? m.qualifiedCategories : [];
          if (quals.length > 0 && catId !== 'DEFAULT' && !quals.includes(catId)) {
            return false;
          }

          const onHoliday = holidayRequests.some(
            (r) =>
              r.status !== 'rejected' &&
              r.staff_id === m.id &&
              dayInfo.isoDate >= r.start_date &&
              dayInfo.isoDate <= r.end_date
          );
          if (onHoliday) return false;

          const st = tracker[m.id];
          if (st.shiftsCount >= maxShiftsPerWeek) return false;
          if (st.assignedHours + slotHours > st.targetHrs + 1.5) return false;

          if (!isShiftWithinAvailability(m, dayKey, slot.start, slot.end).ok) return false;

          const prevShifts = prevWeekShiftsByStaff[m.id] || {};
          if (!hasEnoughRestBeforeDay(m.shifts, prevShifts, dayIdx, slot.start, minRestHours)) {
            return false;
          }
          if (wouldExceedConsecutiveDays(m.shifts, prevShifts, dayIdx, maxConsecutiveDays)) {
            return false;
          }

          return true;
        })
        .map((m) => {
          const st = tracker[m.id];
          const tier = m.skillTier || 'standard';
          const hStats = history[m.id] || { categories: {}, days: {}, lateCloses: 0, sundays: 0 };

          // 1. Proportional target-hours completion (0.0 -> 1.0) so nobody gets left with tiny crumbs
          const pctFilled = st.targetHrs > 0 ? st.assignedHours / st.targetHrs : 1;
          let score = (1 - pctFilled) * 45;

          // 2. Historical category & day affinity
          score += (hStats.categories?.[catId] || 0) * 2.5;
          score += (hStats.days?.[dayKey] || 0) * 1.5;

          // 3. Keyholder & Peak Senior Anchor protection
          if (needsKeyholder && m.isKeyholder) score += 55;
          if (needsPeakSeniorAnchor && (tier === 'senior' || m.isKeyholder)) score += 30;
          if (tier === 'trainee' && dayTraineesAssigned >= 1 && daySeniorsAssigned.size === 0 && dayKeyholdersAssigned.size === 0) {
            score -= 40; // Avoid stacking multiple trainees without an anchor
          }

          // 4. Circadian rhythm consistency (prefer keeping Opens with Opens, Closes with Closes)
          const dominantRhythmCount = st.rhythmCounts[slotRhythm] || 0;
          if (st.shiftsCount > 0 && dominantRhythmCount > 0) {
            score += 10;
          }

          // 5. Fair late-close & Sunday rotation across historical rotas + current week
          if (slotRhythm === 'CLOSE') {
            score -= (hStats.lateCloses + st.weekLateCloses * 2) * 3.5;
          }
          if (dayKey === 'sun') {
            score -= hStats.sundays * 3;
          }

          // 6. Full-time consecutive days off preference (Mon+Tue off when full-time)
          if (preferConsecutiveDaysOff && st.isFullTime && dayIdx === 1) {
            const workedMon = isWorkedShift(m.shifts.mon);
            if (!workedMon) {
              // Monday was off — give a gentle nudge to keep Tuesday off too for a 2-day contiguous break
              score -= 12;
            }
          }

          // 7. Part-Time Thu–Sun priority vs Full-Time balanced midweek/weekend split
          if (isPeakDay) {
            if (!st.isFullTime) {
              score += 36;
            } else {
              if (st.thuSunShifts >= maxFullTimePeakDays) {
                score -= 48;
              } else if (st.thuSunShifts === 0) {
                score += 18;
              } else {
                score += 6;
              }
            }
          } else if (isMidweekDay) {
            if (st.isFullTime) {
              score += 28;
            } else {
              score -= 24;
            }
          }

          return { member: m, score };
        })
        .sort((a, b) => b.score - a.score);

      if (eligibleCandidates.length === 0) {
        notes.push(
          `${dayInfo.label} [${catLabel} ${format12Hour(slot.start)}–${format12Hour(slot.end)}]: no eligible qualified staff available (check availability, rest gap, consecutive days, or assign cover).`
        );
        return;
      }

      const chosen = eligibleCandidates[0].member;
      const chosenTier = chosen.skillTier || 'standard';
      if (chosen.isKeyholder) dayKeyholdersAssigned.add(chosen.id);
      if (chosenTier === 'senior') daySeniorsAssigned.add(chosen.id);
      if (chosenTier === 'trainee') dayTraineesAssigned += 1;

      const targetRow = candidateStaff.find((s) => s.id === chosen.id);
      targetRow.shifts[dayKey] = {
        start: slot.start,
        end: slot.end,
        categoryId: catId,
        label: slot.label || catLabel
      };

      const st = tracker[chosen.id];
      st.assignedHours = Math.round((st.assignedHours + slotHours) * 100) / 100;
      st.shiftsCount += 1;
      st.rhythmCounts[slotRhythm] = (st.rhythmCounts[slotRhythm] || 0) + 1;
      if (slotRhythm === 'CLOSE') st.weekLateCloses += 1;
      if (isPeakDay) st.thuSunShifts += 1;
      if (isMidweekDay) st.midweekShifts += 1;
    });

    const anyKeyholderOnVenue = candidateStaff.some((m) => m.isKeyholder && !m.isCoverOnly);
    if (anyKeyholderOnVenue && orderedSlots.length > 0 && dayKeyholdersAssigned.size === 0) {
      notes.push(
        `⚠️ ${dayInfo.label}: no Keyholder / Supervisor was available for open/close slots — review floor supervision.`
      );
    }

    // Run 15-min coverage gap & skill-pairing audit for this day
    const dayAuditWarnings = runDailyCoverageAndSkillAudit(
      dayKey,
      dayInfo.label,
      candidateStaff,
      { openingHours }
    );
    notes.push(...dayAuditWarnings);
  });

  // Estimate draft loaded labour % against venue's configured targetLabourPct
  let estDraftCost = 0;
  candidateStaff.forEach((m) => {
    const hrs = tracker[m.id]?.assignedHours || 0;
    if (hrs <= 0) return;
    const effRate =
      m.isSalaried && m.contractHours > 0
        ? m.annualSalary / (52 * m.contractHours)
        : Number(m.rate) || 0;
    const onCostMult = m.isSalaried ? 1.15 : 1 + (Number(m.onCostPct ?? 28.4) / 100);
    estDraftCost += hrs * effRate * onCostMult;
  });

  const weeklyGross = Object.values(grossSales || {}).reduce((a, b) => a + (Number(b) || 0), 0);
  const weeklyNet = weeklyGross / 1.2;
  const estLabourPct = weeklyNet > 0 ? (estDraftCost / weeklyNet) * 100 : 0;
  const targetPct = Number(targetLabourPct) || 30;

  if (weeklyNet > 0) {
    const statusTag =
      estLabourPct <= targetPct
        ? `✓ Within ${targetPct.toFixed(1)}% venue target`
        : `⚠️ Over ${targetPct.toFixed(1)}% venue target`;
    notes.unshift(
      `Estimated Draft Labour: ~${estLabourPct.toFixed(1)}% of Net Sales (£${estDraftCost.toFixed(0)} est. loaded cost) — ${statusTag}.`
    );
  }

  const ftSummary = candidateStaff
    .filter((m) => tracker[m.id]?.isFullTime)
    .map((m) => {
      const st = tracker[m.id];
      return `${m.name}: ${st.assignedHours}h (${st.midweekShifts} Mon–Wed, ${st.thuSunShifts} Thu–Sun)`;
    });

  const ptSummary = candidateStaff
    .filter((m) => !m.isCoverOnly && !tracker[m.id]?.isFullTime)
    .map((m) => {
      const st = tracker[m.id];
      return `${m.name}: ${st.assignedHours}h (${st.thuSunShifts}/${st.shiftsCount} Thu–Sun)`;
    });

  if (ftSummary.length > 0) {
    notes.unshift(`Full-Time Split: ${ftSummary.join(' • ')}`);
  }
  if (ptSummary.length > 0) {
    notes.unshift(`Part-Time Priority (Thu–Sun): ${ptSummary.join(' • ')}`);
  }

  return {
    draftStaff: candidateStaff,
    notes
  };
}

export default function RotaAiAssistant({
  isOpen,
  onClose,
  venueId,
  currentViewWeek,
  activeMode,
  isPublished,
  staff,
  categories,
  presetsByDay,
  grossSales,
  targetLabourPct,
  shiftRules,
  holidayRequests,
  lockedDates,
  onUpdateSales,
  onApplyDraftRota
}) {
  const [prompt, setPrompt] = useState('');
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      text: 'Ready to draft using cross-week Sunday→Monday rest checks, skill-tier balancing, fair close rotation, 15-min coverage gap detection, and your category presets.',
      draftPreview: null
    }
  ]);
  const [busy, setBusy] = useState(false);

  const [maxShiftsPerWeek, setMaxShiftsPerWeek] = useState(shiftRules?.maxShiftsPerWeek || 5);
  const [maxConsecutiveDays, setMaxConsecutiveDays] = useState(shiftRules?.maxConsecutiveDays || 6);
  const [minRestHours, setMinRestHours] = useState(shiftRules?.minRestHours || 11);
  const [minShiftHours, setMinShiftHours] = useState(shiftRules?.minShiftHours || 4);
  const [maxShiftHours, setMaxShiftHours] = useState(shiftRules?.maxShiftHours || 12);
  const [fullTimeThresholdHours, setFullTimeThresholdHours] = useState(32);

  useEffect(() => {
    if (shiftRules) {
      setMaxShiftsPerWeek(shiftRules.maxShiftsPerWeek || 5);
      setMaxConsecutiveDays(shiftRules.maxConsecutiveDays || 6);
      setMinRestHours(shiftRules.minRestHours || 11);
      setMinShiftHours(shiftRules.minShiftHours || 4);
      setMaxShiftHours(shiftRules.maxShiftHours || 12);
    }
  }, [shiftRules]);

  if (!isOpen) return null;

  const fetchHistoricalContext = async () => {
    if (!supabase || !venueId) return { pastRotas: [], prevWeekRota: null };
    const prevWeekId = getPreviousIsoWeekId(currentViewWeek);

    const [{ data: recentData }, { data: prevData }] = await Promise.all([
      supabase
        .from('rotas')
        .select('week_id, mode, status, staff, sales')
        .eq('venue_id', venueId)
        .neq('week_id', currentViewWeek.weekId)
        .order('updated_at', { ascending: false })
        .limit(8),
      supabase
        .from('rotas')
        .select('week_id, mode, status, staff')
        .eq('venue_id', venueId)
        .eq('week_id', prevWeekId)
    ]);

    const prevWeekRota =
      (prevData || []).find((r) => r.mode === 'actual') ||
      (prevData || []).find((r) => r.mode === 'projected') ||
      null;

    return {
      pastRotas: recentData || [],
      prevWeekRota
    };
  };

  const handleBuildDraftRota = async (customNote = '') => {
    if (isPublished) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: 'This week is published and locked. Reopen the draft before applying a new rota.',
          draftPreview: null
        }
      ]);
      return;
    }

    setBusy(true);
    try {
      const { pastRotas, prevWeekRota } = await fetchHistoricalContext();
      const result = generateHospitalityDraftRota({
        staff,
        currentViewWeek,
        categories,
        presetsByDay,
        holidayRequests,
        lockedDates,
        pastRotas,
        prevWeekRota,
        grossSales,
        targetLabourPct,
        rules: {
          maxShiftsPerWeek: Number(maxShiftsPerWeek) || 5,
          maxConsecutiveDays: Number(maxConsecutiveDays) || 6,
          minShiftHours: Number(minShiftHours) || 4,
          maxShiftHours: Number(maxShiftHours) || 12,
          minRestHours: Number(minRestHours) || 11,
          fullTimeThresholdHours: Number(fullTimeThresholdHours) || 32,
          maxFullTimePeakDays: 3,
          preferConsecutiveDaysOff: shiftRules?.preferConsecutiveDaysOff !== false,
          enforceOpeningBounds: Boolean(shiftRules?.enforceOpeningBounds),
          openingHours: shiftRules?.openingHours || {}
        }
      });

      const prevWeekNote = prevWeekRota
        ? `Checked ${prevWeekRota.week_id} Sunday boundary for clopens & consecutive-day streaks.`
        : `No prior week (${getPreviousIsoWeekId(currentViewWeek)}) found — drafted fresh.`;

      const summaryText =
        `Drafted ${currentViewWeek.weekId} (${activeMode}):\n• ${prevWeekNote}` +
        (customNote ? `\nPrompt: "${customNote}"` : '') +
        (result.notes.length ? `\n• ${result.notes.join('\n• ')}` : '');

      setMessages((prev) => [
        ...prev,
        ...(customNote ? [{ role: 'user', text: customNote, draftPreview: null }] : []),
        {
          role: 'assistant',
          text: summaryText,
          draftPreview: result.draftStaff
        }
      ]);
    } finally {
      setBusy(false);
    }
  };

  const handlePromptSubmit = async (e) => {
    e.preventDefault();
    const trimmed = prompt.trim();
    if (!trimmed || busy) return;
    setPrompt('');

    const lower = trimmed.toLowerCase();
    const salesMatch = lower.match(/\b(mon|tue|wed|thu|fri|sat|sun)\b.*?\b(\d+(?:\.\d+)?)\b/);
    if ((lower.includes('sale') || lower.includes('taking') || lower.includes('gross')) && salesMatch) {
      const dayKey = salesMatch[1];
      const amount = Number(salesMatch[2]);
      setMessages((prev) => [
        ...prev,
        { role: 'user', text: trimmed, draftPreview: null },
        {
          role: 'assistant',
          text: `Updated ${dayKey.toUpperCase()} gross takings to £${amount.toFixed(2)}.`,
          draftPreview: null
        }
      ]);
      onUpdateSales?.(dayKey, amount);
      return;
    }

    await handleBuildDraftRota(trimmed);
  };

  const keyholderCount = staff.filter((s) => s.isKeyholder && !s.isCoverOnly).length;

  return (
    <div className="fixed inset-0 bg-slate-900/45 backdrop-blur-xs flex justify-end z-50">
      <div className="bg-white h-full w-full max-w-xl shadow-2xl border-l border-slate-200 p-4 sm:p-5 flex flex-col text-xs">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-purple-600 text-white flex items-center justify-center shadow-xs">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-extrabold text-slate-900 text-sm">Rota Helper</h2>
              <p className="text-[10px] text-slate-400 font-medium">
                Target Labour: {Number(targetLabourPct || 30).toFixed(1)}% • {keyholderCount} Keyholder(s)
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Employment & Shift Guardrails */}
        <div className="p-2.5 bg-slate-50 border border-slate-200/80 rounded-2xl mb-3 space-y-2">
          <div className="flex items-center justify-between text-[10px] font-extrabold uppercase text-slate-500">
            <span className="flex items-center gap-1.5">
              <SlidersHorizontal className="w-3 h-3 text-purple-600" />
              <span>Venue Shift & Fatigue Guardrails</span>
            </span>
            <span className="text-[9px] text-slate-400">Defaults from Settings</span>
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
            <div>
              <label className="text-[9px] font-bold text-slate-400 uppercase block mb-0.5">
                Max Wk
              </label>
              <select
                value={maxShiftsPerWeek}
                onChange={(e) => setMaxShiftsPerWeek(Number(e.target.value))}
                className="w-full bg-white border border-slate-200 rounded-lg p-1.5 font-bold text-slate-800"
              >
                <option value={5}>5 sh</option>
                <option value={6}>6 sh</option>
              </select>
            </div>
            <div>
              <label className="text-[9px] font-bold text-slate-400 uppercase block mb-0.5">
                Max Run
              </label>
              <select
                value={maxConsecutiveDays}
                onChange={(e) => setMaxConsecutiveDays(Number(e.target.value))}
                className="w-full bg-white border border-slate-200 rounded-lg p-1.5 font-bold text-slate-800"
              >
                <option value={5}>5d run</option>
                <option value={6}>6d run</option>
                <option value={7}>7d run</option>
              </select>
            </div>
            <div>
              <label className="text-[9px] font-bold text-slate-400 uppercase block mb-0.5">
                Shortest
              </label>
              <input
                type="number"
                step="0.5"
                min="1"
                max="12"
                value={minShiftHours}
                onChange={(e) => setMinShiftHours(Number(e.target.value))}
                className="w-full bg-white border border-slate-200 rounded-lg p-1.5 font-bold text-slate-800"
              />
            </div>
            <div>
              <label className="text-[9px] font-bold text-slate-400 uppercase block mb-0.5">
                Longest
              </label>
              <input
                type="number"
                step="0.5"
                min="4"
                max="16"
                value={maxShiftHours}
                onChange={(e) => setMaxShiftHours(Number(e.target.value))}
                className="w-full bg-white border border-slate-200 rounded-lg p-1.5 font-bold text-slate-800"
              />
            </div>
            <div>
              <label className="text-[9px] font-bold text-slate-400 uppercase block mb-0.5">
                Min Rest
              </label>
              <select
                value={minRestHours}
                onChange={(e) => setMinRestHours(Number(e.target.value))}
                className="w-full bg-white border border-slate-200 rounded-lg p-1.5 font-bold text-slate-800"
              >
                <option value={11}>11h</option>
                <option value={10}>10h</option>
                <option value={9}>9h</option>
              </select>
            </div>
            <div>
              <label className="text-[9px] font-bold text-slate-400 uppercase block mb-0.5">
                FT Hrs
              </label>
              <input
                type="number"
                min="20"
                max="48"
                value={fullTimeThresholdHours}
                onChange={(e) => setFullTimeThresholdHours(Number(e.target.value))}
                className="w-full bg-white border border-slate-200 rounded-lg p-1.5 font-bold text-slate-800"
              />
            </div>
          </div>
        </div>

        <div className="mb-3">
          <button
            type="button"
            disabled={busy || staff.length === 0}
            onClick={() => handleBuildDraftRota('')}
            className="w-full py-2.5 px-3 bg-purple-600 hover:bg-purple-700 text-white rounded-xl font-extrabold text-xs flex items-center justify-center gap-1.5 transition shadow-xs disabled:opacity-40"
          >
            <Wand2 className="w-3.5 h-3.5" />
            <span>{busy ? 'Allocating & Auditing Coverage...' : `Draft ${currentViewWeek.weekId} From Presets & Rules`}</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto space-y-2.5 pr-1 mb-3">
          {messages.map((msg, i) => (
            <div
              key={i}
              className={`p-3 rounded-2xl whitespace-pre-line ${
                msg.role === 'user'
                  ? 'bg-slate-900 text-white ml-6 font-medium'
                  : 'bg-slate-50 border border-slate-200/80 text-slate-700 mr-2'
              }`}
            >
              <div>{msg.text}</div>

              {msg.draftPreview && (
                <div className="mt-3 pt-2.5 border-t border-slate-200/80 space-y-2">
                  <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 bg-white rounded-xl border border-slate-200/70 p-2">
                    {msg.draftPreview.map((m) => {
                      const activeShifts = DAY_KEYS
                        .map((dk) => {
                          const sh = m.shifts?.[dk];
                          if (!sh || sh.isOff) return null;
                          const tag = sh.label ? ` (${sh.label})` : '';
                          return `${dk.toUpperCase()} ${format12Hour(sh.start)}–${format12Hour(sh.end)}${tag}`;
                        })
                        .filter(Boolean);

                      return (
                        <div key={m.id} className="py-1.5 flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-bold text-slate-900 shrink-0 flex items-center gap-1">
                            <span>{m.name}</span>
                            {m.isKeyholder && <KeyRound className="w-3 h-3 text-amber-600" title="Keyholder" />}
                            {m.skillTier === 'senior' && (
                              <span className="text-[8px] font-black px-1 rounded bg-purple-100 text-purple-800">SR</span>
                            )}
                            {m.skillTier === 'trainee' && (
                              <span className="text-[8px] font-black px-1 rounded bg-amber-50 text-amber-800">TR</span>
                            )}
                          </span>
                          <span className="text-slate-500 text-right truncate">
                            {activeShifts.length > 0 ? activeShifts.join(' • ') : 'OFF'}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      onApplyDraftRota?.(msg.draftPreview);
                      onClose();
                    }}
                    className="w-full py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 transition"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Apply Draft to {currentViewWeek.weekId}</span>
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>

        <form onSubmit={handlePromptSubmit} className="flex items-center gap-2 pt-2 border-t border-slate-100">
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="e.g. Draft week or 'sat sales 3400'..."
            className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900"
          />
          <button
            type="submit"
            disabled={busy}
            className="p-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl transition"
            title="Send"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </form>
      </div>
    </div>
  );
}