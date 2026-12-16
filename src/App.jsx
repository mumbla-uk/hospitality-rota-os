import React, { useState, useEffect, useMemo } from 'react';
import { 
  DollarSign, 
  Download, 
  X, 
  Plane, 
  Coffee, 
  CloudCheck, 
  Plus, 
  ChevronLeft, 
  ChevronRight, 
  CheckCircle2, 
  XCircle, 
  Trash2, 
  Lock, 
  Unlock, 
  ShieldCheck, 
  CalendarX2, 
  Bell, 
  Sliders, 
  UserPlus, 
  Clock, 
  TrendingUp, 
  Receipt, 
  Eye, 
  EyeOff, 
  UserCheck, 
  FileText, 
  Edit2, 
  Check,
  Umbrella,
  GitCompare,
  LogOut,
  Copy,
  ClipboardList,
  Rows3,
  Rows4,
  Calendar as CalendarIcon,
  Smartphone,
  Columns3,
  FileSpreadsheet,
  Ban,
  AlertTriangle,
  Sparkles,
  Save,
  KeyRound
} from 'lucide-react';
import jsPDF from 'jspdf';
import { supabase } from './supabase';
import AuthPortal from './AuthPortal';
import RotaAiAssistant, { isShiftWithinAvailability } from './RotaAiAssistant';

const WORKSPACE_DEFAULT_ON_COST = 28.4;

const DEFAULT_PAYROLL_RATES = {
  nlwRate: 12.21,
  erNiRate: 15.0,
  erNiWeeklyThreshold: 96.0,
  pensionRate: 3.0,
  holidayAccrualRate: 12.07
};

const DEFAULT_SHIFT_RULES = {
  maxShiftsPerWeek: 5,
  maxConsecutiveDays: 6,
  preferConsecutiveDaysOff: true,
  minShiftHours: 4,
  maxShiftHours: 12,
  minRestHours: 11,
  enforceOpeningBounds: false,
  openingHours: {
    mon: { open: '10:00', close: '00:00' },
    tue: { open: '10:00', close: '00:00' },
    wed: { open: '10:00', close: '00:00' },
    thu: { open: '10:00', close: '01:00' },
    fri: { open: '10:00', close: '02:00' },
    sat: { open: '10:00', close: '02:00' },
    sun: { open: '11:00', close: '00:00' }
  }
};

const ON_COST_PRESETS = [
  { id: 'DEFAULT', label: 'Role Default (Auto NI, Pension & Holiday)', pct: null, isDefault: true },
  { id: 'UNDER_21', label: 'Under 21 / Apprentice — Holiday only (12.1%)', pct: 12.1 },
  { id: 'PENSION_OPT_OUT', label: 'Adult, Pension Opt-Out (25%)', pct: 25.0 },
  { id: 'EMP_ALLOWANCE', label: 'Employment Allowance Active (14%)', pct: 14.0 },
  { id: 'CUSTOM', label: 'Custom Total On-Cost %', pct: null }
];

const PALE_BLUE_DEFAULT_CATEGORY = {
  id: 'DEFAULT',
  label: 'Default',
  color: '#3B82F6',
  bg: '#EFF6FF',
  text: '#1E3A8A'
};

const BLANK_CATEGORIES = [];

const BLANK_PRESETS_BY_DAY = {
  default: [],
  mon: [],
  tue: [],
  wed: [],
  thu: [],
  fri: [],
  sat: [],
  sun: []
};

const DEFAULT_WEEK_AVAILABILITY = {
  mon: { type: 'ALL_DAY', start: '12:00', end: '01:00' },
  tue: { type: 'ALL_DAY', start: '12:00', end: '01:00' },
  wed: { type: 'ALL_DAY', start: '12:00', end: '01:00' },
  thu: { type: 'ALL_DAY', start: '12:00', end: '01:00' },
  fri: { type: 'ALL_DAY', start: '12:00', end: '01:00' },
  sat: { type: 'ALL_DAY', start: '12:00', end: '01:00' },
  sun: { type: 'ALL_DAY', start: '12:00', end: '01:00' }
};

function normalizeDayAvailability(rawVal) {
  if (!rawVal || rawVal === 'FULL') {
    return { type: 'ALL_DAY', start: '12:00', end: '01:00' };
  }
  if (rawVal === 'NONE') {
    return { type: 'OFF', start: '12:00', end: '01:00' };
  }
  if (rawVal === 'AM') {
    return { type: 'WINDOW', start: '08:00', end: '16:00' };
  }
  if (rawVal === 'PM') {
    return { type: 'WINDOW', start: '16:00', end: '02:00' };
  }
  if (typeof rawVal === 'object' && rawVal.type) {
    return {
      type: rawVal.type,
      start: rawVal.start || '12:00',
      end: rawVal.end || '01:00'
    };
  }
  return { type: 'ALL_DAY', start: '12:00', end: '01:00' };
}

function normalizeWeekAvailability(availObj) {
  const days = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const out = {};
  days.forEach((d) => {
    out[d] = normalizeDayAvailability(availObj?.[d]);
  });
  return out;
}

function timeToMins(timeStr) {
  if (!timeStr) return null;
  const [h, m] = timeStr.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

function getAvailabilityOverlayVisual(dayAvail) {
  if (!dayAvail || dayAvail.type === 'ALL_DAY') {
    return { overlay: 'NONE' };
  }
  if (dayAvail.type === 'OFF') {
    return { overlay: 'FULL_OFF' };
  }
  if (dayAvail.type === 'WINDOW' && dayAvail.start && dayAvail.end) {
    const sMins = timeToMins(dayAvail.start);
    let eMins = timeToMins(dayAvail.end);
    if (sMins !== null && eMins !== null) {
      if (eMins <= sMins) eMins += 24 * 60;
      if (sMins >= 13 * 60) {
        return { overlay: 'AM_UNAVAILABLE' };
      }
      if (eMins <= 17 * 60) {
        return { overlay: 'PM_UNAVAILABLE' };
      }
    }
  }
  return { overlay: 'NONE' };
}

function getShiftAvailabilityWarning(member, dayKey, shiftData) {
  if (!member || !shiftData || isNonWorkedMarker(shiftData) || !shiftData.start || !shiftData.end) {
    return null;
  }
  const dayAvail = normalizeDayAvailability(member.availability?.[dayKey]);
  const dayLabel = dayKey.toUpperCase();

  if (dayAvail.type === 'OFF') {
    return `${member.name} is marked as OFF on ${dayLabel}. Assign this shift anyway?`;
  }

  if (dayAvail.type === 'WINDOW' && dayAvail.start && dayAvail.end) {
    const sMins = timeToMins(shiftData.start);
    let eMins = timeToMins(shiftData.end);
    const wStart = timeToMins(dayAvail.start);
    let wEnd = timeToMins(dayAvail.end);

    if (sMins !== null && eMins !== null && wStart !== null && wEnd !== null) {
      if (eMins <= sMins) eMins += 24 * 60;
      if (wEnd <= wStart) wEnd += 24 * 60;

      if (sMins < wStart || eMins > wEnd) {
        return `${member.name}'s ${dayLabel} availability is ${format12Hour(dayAvail.start)} – ${format12Hour(dayAvail.end)}, which contradicts ${format12Hour(shiftData.start)} – ${format12Hour(shiftData.end)}. Assign anyway?`;
      }
    }
  }

  return null;
}

const BLANK_BENCHMARKS = {
  hours: { mon: 0, tue: 0, wed: 0, thu: 0, fri: 0, sat: 0, sun: 0 },
  staffCount: { mon: 0, tue: 0, wed: 0, thu: 0, fri: 0, sat: 0, sun: 0 }
};

const DEFAULT_BREAK_RULES = {
  paid: false,
  tiers: []
};

const DEFAULT_HOLIDAY_RULES = {
  maxPerDay: 2,
  allowConsecutiveWeekends: false,
  leadTimeShortDays: 7,
  leadTimeLongDays: 14
};

const BLANK_SHIFTS = {
  mon: { isOff: true },
  tue: { isOff: true },
  wed: { isOff: true },
  thu: { isOff: true },
  fri: { isOff: true },
  sat: { isOff: true },
  sun: { isOff: true },
};

const BLANK_SALES = { mon: 0, tue: 0, wed: 0, thu: 0, fri: 0, sat: 0, sun: 0 };

const MINUTE_STEPS = ['00', '15', '30', '45'];
const HOURS_12 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

function toLocalISODate(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseLocalDate(isoStr) {
  const [y, m, d] = isoStr.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function timeTo24h(hour12, minuteStr, period) {
  let h = Number(hour12) % 12;
  if (period === 'PM') h += 12;
  const safeMin = MINUTE_STEPS.includes(minuteStr) ? minuteStr : '00';
  return `${String(h).padStart(2, '0')}:${safeMin}`;
}

function parse24hToParts(timeStr) {
  if (!timeStr) return { hour12: 12, minute: '00', period: 'PM' };
  const [hRaw, mRaw] = timeStr.split(':');
  const h24 = parseInt(hRaw, 10) || 0;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const hour12 = h24 % 12 || 12;
  const mNum = parseInt(mRaw, 10) || 0;
  const snappedMin = MINUTE_STEPS.reduce((prev, curr) =>
    Math.abs(parseInt(curr, 10) - mNum) < Math.abs(parseInt(prev, 10) - mNum) ? curr : prev
  );
  return { hour12, minute: snappedMin, period };
}

function formatFriendlyDate(dateStr, includeDayName = true) {
  if (!dateStr) return '';
  const dateObj = parseLocalDate(dateStr);
  const dayName = dateObj.toLocaleDateString('en-GB', { weekday: 'long' });
  const monthName = dateObj.toLocaleDateString('en-GB', { month: 'long' });
  const day = dateObj.getDate();
  const getOrdinal = (n) => {
    const s = ['th', 'st', 'nd', 'rd'];
    const v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  };
  return includeDayName ? `${dayName} ${getOrdinal(day)} ${monthName}` : `${getOrdinal(day)} ${monthName}`;
}

function formatRange(startStr, endStr) {
  if (!startStr) return '';
  if (!endStr || startStr === endStr) return formatFriendlyDate(startStr, true);
  return `${formatFriendlyDate(startStr, true)} → ${formatFriendlyDate(endStr, true)}`;
}

function getISOWeekDetails(dateObj) {
  const target = new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate());
  const dayNr = (target.getDay() + 6) % 7;
  target.setDate(target.getDate() - dayNr + 3);
  const firstThursday = target.valueOf();
  target.setMonth(0, 1);
  if (target.getDay() !== 4) target.setMonth(0, 1 + ((4 - target.getDay()) + 7) % 7);
  const weekNum = 1 + Math.ceil((firstThursday - target) / 604800000);
  const year = new Date(firstThursday).getFullYear();

  const monDate = new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate());
  const day = monDate.getDay();
  const diff = monDate.getDate() - day + (day === 0 ? -6 : 1);
  monDate.setDate(diff);

  const daysArray = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((key, index) => {
    const d = new Date(monDate.getFullYear(), monDate.getMonth(), monDate.getDate() + index);
    return {
      key,
      label: key.toUpperCase(),
      date: String(d.getDate()).padStart(2, '0'),
      month: d.toLocaleString('en-GB', { month: 'short' }),
      isoDate: toLocalISODate(d),
      fullDate: d
    };
  });

  const weekId = `${year}-W${String(weekNum).padStart(2, '0')}`;
  return { year, weekNum, weekId, daysArray, monDate };
}

const format12Hour = (timeStr) => {
  if (!timeStr) return '';
  const [hStr, mStr] = timeStr.split(':');
  let h = parseInt(hStr, 10);
  const ampm = h >= 12 ? 'pm' : 'am';
  h = h % 12 || 12;
  return `${h}${mStr !== '00' ? `:${mStr}` : ''}${ampm}`;
};

const isNonWorkedMarker = (shift) =>
  Boolean(shift?.isOff || shift?.isHoliday || shift?.isPaidHoliday || shift?.isUnpaidLeave || shift?.isSsp);

const getShiftHoursBreakdown = (shift, breakRules = DEFAULT_BREAK_RULES, isSalaried = false) => {
  if (!shift || isNonWorkedMarker(shift) || !shift.start || !shift.end) {
    return { rawHours: 0, breakMinutes: 0, paidHours: 0 };
  }
  const [sH, sM] = shift.start.split(':').map(Number);
  const [eH, eM] = shift.end.split(':').map(Number);
  let startMinutes = sH * 60 + sM;
  let endMinutes = eH * 60 + eM;
  if (endMinutes <= startMinutes) endMinutes += 24 * 60;

  const rawHours = Math.round(((endMinutes - startMinutes) / 60) * 100) / 100;

  const sortedTiers = [...(breakRules?.tiers || [])].sort((a, b) => Number(b.minHours) - Number(a.minHours));
  const matchedTier = sortedTiers.find((t) => rawHours >= Number(t.minHours));
  const breakMinutes = matchedTier ? Number(matchedTier.breakMinutes) : 0;

  const deductMinutes = !isSalaried && !breakRules?.paid ? breakMinutes : 0;
  const paidHours = Math.max(0, Math.round((rawHours - deductMinutes / 60) * 100) / 100);

  return { rawHours, breakMinutes, paidHours };
};

const getPresetIdFromPct = (pct) => {
  if (pct === null || pct === undefined || pct === '') return 'DEFAULT';
  const num = Number(pct);
  const match = ON_COST_PRESETS.find((p) => !p.isDefault && p.pct !== null && Math.abs(p.pct - num) < 0.05);
  return match ? match.id : 'CUSTOM';
};

function computeMemberPayroll(member, workedHours, payrollRates = DEFAULT_PAYROLL_RATES) {
  const erNiRate = (Number(payrollRates.erNiRate) || 15.0) / 100;
  const erNiThreshold = Number(payrollRates.erNiWeeklyThreshold) || 96.0;
  const pensionRate = (Number(payrollRates.pensionRate) || 3.0) / 100;
  const holidayAccrualRate = (Number(payrollRates.holidayAccrualRate) || 12.07) / 100;
  const nlwRate = Number(payrollRates.nlwRate) || 12.21;

  const effectiveRate = member.isSalaried && member.contractHours > 0
    ? member.annualSalary / (52 * member.contractHours)
    : Number(member.rate) || 0;

  const impliedActualHourlyRate =
    member.isSalaried && workedHours > 0 && member.annualSalary > 0
      ? (member.annualSalary / 52) / workedHours
      : effectiveRate;

  const isNlwBreach =
    member.isSalaried &&
    member.annualSalary > 0 &&
    workedHours > 0 &&
    impliedActualHourlyRate < nlwRate;

  const gross = workedHours * effectiveRate;
  const hasCustomOverride = member.onCostPct !== null && member.onCostPct !== undefined && member.onCostPct !== '';

  let ni = 0;
  let pension = 0;
  let holiday = 0;
  let basisLabel = 'Default';

  if (member.isCoverOnly) {
    ni = gross > erNiThreshold ? (gross - erNiThreshold) * erNiRate : 0;
    pension = 0;
    holiday = 0;
    basisLabel = gross > erNiThreshold ? `Cover (NI > £${erNiThreshold})` : 'Cover (Under NI)';
  } else if (member.isSalaried) {
    if (hasCustomOverride) {
      const overridePct = Number(member.onCostPct);
      const totalCustom = gross * (overridePct / 100);
      pension = gross * pensionRate;
      ni = Math.max(0, totalCustom - pension);
      holiday = 0;
      basisLabel = `Salary (${overridePct.toFixed(1)}%)`;
    } else {
      ni = gross > erNiThreshold ? (gross - erNiThreshold) * erNiRate : 0;
      pension = gross * pensionRate;
      holiday = 0;
      basisLabel = 'Salary (No Hol)';
    }
  } else {
    if (hasCustomOverride) {
      const overridePct = Number(member.onCostPct);
      if (Math.abs(overridePct - 12.1) < 0.05) {
        holiday = gross * holidayAccrualRate;
        ni = 0;
        pension = 0;
        basisLabel = 'U21 / Holiday Only';
      } else if (Math.abs(overridePct - 25.0) < 0.05) {
        holiday = gross * holidayAccrualRate;
        ni = gross * 0.1293;
        pension = 0;
        basisLabel = 'Opt-Out (25%)';
      } else if (Math.abs(overridePct - 14.0) < 0.05) {
        holiday = gross * holidayAccrualRate;
        pension = gross * 0.0193;
        ni = 0;
        basisLabel = 'Emp Allow (14%)';
      } else {
        const totalCustom = gross * (overridePct / 100);
        holiday = Math.min(totalCustom, gross * holidayAccrualRate);
        const rem = Math.max(0, totalCustom - holiday);
        pension = Math.min(rem, gross * pensionRate);
        ni = Math.max(0, rem - pension);
        basisLabel = `Custom (${overridePct.toFixed(1)}%)`;
      }
    } else {
      ni = gross * 0.133;
      pension = gross * pensionRate;
      holiday = gross * holidayAccrualRate;
      basisLabel = 'Default (28.4%)';
    }
  }

  const onCostAmount = ni + pension + holiday;
  const totalCost = gross + onCostAmount;
  const effectiveOnCostPct = gross > 0 ? (onCostAmount / gross) * 100 : 0;

  return {
    effectiveRate,
    impliedActualHourlyRate,
    isNlwBreach,
    gross,
    ni,
    pension,
    holiday,
    onCostAmount,
    totalCost,
    effectiveOnCostPct,
    isCustomOnCost: hasCustomOverride,
    basisLabel
  };
}

function QuickTimePad({ label, value24, onChange24 }) {
  const parts = parse24hToParts(value24);

  const handleHourClick = (h12) => {
    onChange24(timeTo24h(h12, parts.minute, parts.period));
  };

  const handleMinuteClick = (minStr) => {
    onChange24(timeTo24h(parts.hour12, minStr, parts.period));
  };

  const handlePeriodToggle = (nextPeriod) => {
    onChange24(timeTo24h(parts.hour12, parts.minute, nextPeriod));
  };

  return (
    <div className="p-2.5 bg-slate-50 border border-slate-200/80 rounded-xl">
      <div className="flex items-center justify-between mb-2">
        <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
          {label}: <strong className="text-slate-900">{format12Hour(value24)}</strong>
        </span>

        <div className="relative inline-grid grid-cols-2 bg-slate-200/80 p-0.5 rounded-lg text-[10px] font-black select-none">
          <button
            type="button"
            onClick={() => handlePeriodToggle('AM')}
            className={`px-2 py-0.5 rounded-md transition ${
              parts.period === 'AM' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            AM
          </button>
          <button
            type="button"
            onClick={() => handlePeriodToggle('PM')}
            className={`px-2 py-0.5 rounded-md transition ${
              parts.period === 'PM' ? 'bg-slate-900 text-white shadow-2xs' : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            PM
          </button>
        </div>
      </div>

      <div className="grid grid-cols-6 gap-1 mb-1.5">
        {HOURS_12.map((h) => (
          <button
            key={h}
            type="button"
            onClick={() => handleHourClick(h)}
            className={`py-1 rounded-md text-[11px] font-bold border transition ${
              parts.hour12 === h
                ? 'bg-purple-600 text-white border-purple-600 shadow-2xs'
                : 'bg-white text-slate-700 border-slate-200 hover:border-purple-300'
            }`}
          >
            {h}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-4 gap-1">
        {MINUTE_STEPS.map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => handleMinuteClick(m)}
            className={`py-1 rounded-md text-[11px] font-extrabold border transition ${
              parts.minute === m
                ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
            }`}
          >
            :{m}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function App() {
  const [activeVenue, setActiveVenue] = useState(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [activeMode, setActiveMode] = useState('PROJECTED');
  const [compactView, setCompactView] = useState(false);

  const [mobileViewMode, setMobileViewMode] = useState('MINIMAL');
  const [mobileSelectedDay, setMobileSelectedDay] = useState('mon');

  const nextWeekDate = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return d;
  }, []);

  const [activeDate, setActiveDate] = useState(nextWeekDate);
  const currentViewWeek = useMemo(() => getISOWeekDetails(activeDate), [activeDate]);

  const [showWeekCalendar, setShowWeekCalendar] = useState(false);
  const [pickerMonthDate, setPickerMonthDate] = useState(nextWeekDate);

  useEffect(() => {
    async function initSession() {
      const impersonated = sessionStorage.getItem('nd_impersonate_venue');
      if (impersonated) {
        setActiveVenue(JSON.parse(impersonated));
        setAuthChecking(false);
        return;
      }

      if (!supabase) {
        setAuthChecking(false);
        return;
      }

      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user) {
        const { data: venueData } = await supabase
          .from('venues')
          .select('*')
          .eq('owner_id', session.user.id)
          .maybeSingle();

        if (venueData && venueData.status !== 'suspended') {
          setActiveVenue(venueData);
        }
      }
      setAuthChecking(false);
    }

    initSession();
  }, []);

  const handleVenueLogout = async () => {
    sessionStorage.removeItem('nd_impersonate_venue');
    if (supabase) await supabase.auth.signOut();
    setActiveVenue(null);
  };

  const [venueStaffList, setVenueStaffList] = useState([]);
  const [categories, setCategories] = useState(BLANK_CATEGORIES);
  const [categoriesDirty, setCategoriesDirty] = useState(false);

  const [presetsByDay, setPresetsByDay] = useState(BLANK_PRESETS_BY_DAY);
  const [presetsDirty, setPresetsDirty] = useState(false);

  const [availabilityDirty, setAvailabilityDirty] = useState(false);

  const [shiftDisplayMode, setShiftDisplayMode] = useState('TIME');
  const [benchmarks, setBenchmarks] = useState(BLANK_BENCHMARKS);
  const [targetLabourPct, setTargetLabourPct] = useState(30.0);
  const [shiftRules, setShiftRules] = useState(DEFAULT_SHIFT_RULES);
  const [breakRules, setBreakRules] = useState(DEFAULT_BREAK_RULES);
  const [holidayRules, setHolidayRules] = useState(DEFAULT_HOLIDAY_RULES);
  const [payrollRates, setPayrollRates] = useState(DEFAULT_PAYROLL_RATES);

  const [staff, setStaff] = useState([]);
  const [grossSales, setGrossSales] = useState(BLANK_SALES);
  const [draftStatus, setDraftStatus] = useState('draft');
  const [syncStatus, setSyncStatus] = useState('synced');
  const [showAvailabilityOverlay, setShowAvailabilityOverlay] = useState(true);

  const [projectedComparisonData, setProjectedComparisonData] = useState(null);

  const [holidayRequests, setHolidayRequests] = useState([]);
  const [activityLogs, setActivityLogs] = useState([]);
  const [lockedDates, setLockedDates] = useState([]);

  const [activeCell, setActiveCell] = useState(null);
  const [customStart, setCustomStart] = useState('16:00');
  const [customEnd, setCustomEnd] = useState('01:00');
  const [customCategory, setCustomCategory] = useState('');

  const [showDownloadModal, setShowDownloadModal] = useState(false);
  const [downloadFormat, setDownloadFormat] = useState('PDF');
  const [isExporting, setIsExporting] = useState(false);

  const [showSettings, setShowSettings] = useState(false);
  const [showAiHelper, setShowAiHelper] = useState(false);
  const [settingsTab, setSettingsTab] = useState('STAFF');
  const [showGmPortal, setShowGmPortal] = useState(false);
  const [gmPortalTab, setGmPortalTab] = useState('QUEUE');
  const [gmSortBy, setGmSortBy] = useState('SUBMISSION');
  const [gmFilter, setGmFilter] = useState('ALL');
  const [copiedStaffLink, setCopiedStaffLink] = useState(false);
  const [copiedPinLink, setCopiedPinLink] = useState(false);

  const [showDateLocker, setShowDateLocker] = useState(false);
  const [newLockDate, setNewLockDate] = useState('');
  const [newLockReason, setNewLockReason] = useState('Blackout / Event');

  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffPhone, setNewStaffPhone] = useState('');
  const [newStaffEmail, setNewStaffEmail] = useState('');
  const [newStaffPin, setNewStaffPin] = useState('');
  const [newStaffRole, setNewStaffRole] = useState('user');
  const [newStaffSkillTier, setNewStaffSkillTier] = useState('standard');
  const [newStaffRate, setNewStaffRate] = useState('13.00');
  const [newStaffTargetHours, setNewStaffTargetHours] = useState('35');
  const [newStaffIsSalaried, setNewStaffIsSalaried] = useState(false);
  const [newStaffSalary, setNewStaffSalary] = useState('34000');
  const [newStaffContractHours, setNewStaffContractHours] = useState('45');
  const [newStaffIsCoverOnly, setNewStaffIsCoverOnly] = useState(false);
  const [newStaffIsKeyholder, setNewStaffIsKeyholder] = useState(false);
  const [newStaffQualifiedCategories, setNewStaffQualifiedCategories] = useState([]);
  const [newStaffOnCostPreset, setNewStaffOnCostPreset] = useState('DEFAULT');
  const [newStaffCustomOnCost, setNewStaffCustomOnCost] = useState('28.4');

  const [editingStaffMember, setEditingStaffMember] = useState(null);
  const [editStaffName, setEditStaffName] = useState('');
  const [editStaffPhone, setEditStaffPhone] = useState('');
  const [editStaffEmail, setEditStaffEmail] = useState('');
  const [editStaffPin, setEditStaffPin] = useState('');
  const [editStaffRole, setEditStaffRole] = useState('user');
  const [editStaffSkillTier, setEditStaffSkillTier] = useState('standard');
  const [editStaffIsSalaried, setEditStaffIsSalaried] = useState(false);
  const [editStaffSalary, setEditStaffSalary] = useState('34000');
  const [editStaffContractHours, setEditStaffContractHours] = useState('45');
  const [editStaffRate, setEditStaffRate] = useState('13.00');
  const [editStaffTargetHours, setEditStaffTargetHours] = useState('35');
  const [editStaffIsKeyholder, setEditStaffIsKeyholder] = useState(false);
  const [editStaffQualifiedCategories, setEditStaffQualifiedCategories] = useState([]);
  const [editStaffOnCostPreset, setEditStaffOnCostPreset] = useState('DEFAULT');
  const [editStaffCustomOnCost, setEditStaffCustomOnCost] = useState('28.4');

  const [newBreakMinHours, setNewBreakMinHours] = useState('6');
  const [newBreakMinutes, setNewBreakMinutes] = useState('20');

  const [presetDayTarget, setPresetDayTarget] = useState('default');
  const [newPresetLabel, setNewPresetLabel] = useState('');
  const [newPresetStart, setNewPresetStart] = useState('16:00');
  const [newPresetEnd, setNewPresetEnd] = useState('01:00');
  const [newPresetCategory, setNewPresetCategory] = useState('');

  const [editingCategoryId, setEditingCategoryId] = useState(null);
  const [editCategoryLabel, setEditCategoryLabel] = useState('');
  const [editCategoryColor, setEditCategoryColor] = useState('#3B82F6');
  const [newCatLabel, setNewCatLabel] = useState('');
  const [newCatColor, setNewCatColor] = useState('#3B82F6');

  const venueId = activeVenue?.id || '';
  const configRecordId = `${venueId}_config`;
  const isPublished = draftStatus === 'published';

  const hasAnyAdmin = useMemo(() => {
    return venueStaffList.some(
      (s) => s.is_active !== false && (s.access_role || 'user') === 'admin'
    );
  }, [venueStaffList]);

  const handleQuickAddSelfAsAdmin = async () => {
    if (!activeVenue || !supabase) return;
    const ownerDisplayName = `${activeVenue.first_name || ''} ${activeVenue.last_name || ''}`.trim() || activeVenue.username || 'Admin';
    const suggestedPin = String(Math.floor(1000 + Math.random() * 9000));
    const pin = prompt(`Set your 4-digit PIN as ${ownerDisplayName} (Admin):`, suggestedPin);
    if (!pin) return;
    const cleanPin = pin.replace(/\D/g, '').slice(0, 4);
    if (cleanPin.length !== 4) {
      alert('PIN must be 4 digits.');
      return;
    }

    const id = `${venueId}_owner_${Date.now()}`;
    const { error } = await supabase.from('venue_staff').insert({
      id,
      venue_id: venueId,
      name: ownerDisplayName,
      email: activeVenue.email || null,
      access_role: 'admin',
      skill_tier: 'senior',
      is_cover_only: false,
      is_keyholder: true,
      qualified_categories: [],
      is_salaried: true,
      annual_salary: 0,
      contract_hours: 40,
      rate: 0,
      target_weekly_hours: 40,
      availability: DEFAULT_WEEK_AVAILABILITY,
      is_active: true,
      display_order: 0
    });

    if (!error) {
      const { error: pinErr } = await supabase.rpc('set_staff_pin_hash', {
        p_venue_id: venueId,
        p_staff_id: id,
        p_pin: cleanPin
      });
      if (pinErr) alert(pinErr.message);
      fetchVenueStaffAndConfig();
    }
  };

  const weekPickerDays = useMemo(() => {
    const y = pickerMonthDate.getFullYear();
    const m = pickerMonthDate.getMonth();
    const first = new Date(y, m, 1);
    const last = new Date(y, m + 1, 0);
    let startOffset = first.getDay() - 1;
    if (startOffset === -1) startOffset = 6;

    const cells = [];
    for (let i = 0; i < startOffset; i++) {
      cells.push({ dateObj: null, isCurrentMonth: false });
    }
    for (let d = 1; d <= last.getDate(); d++) {
      const dt = new Date(y, m, d);
      const wInfo = getISOWeekDetails(dt);
      cells.push({
        dayNumber: d,
        dateObj: dt,
        isoDate: toLocalISODate(dt),
        weekId: wInfo.weekId,
        isCurrentMonth: true
      });
    }
    return cells;
  }, [pickerMonthDate]);

  const handleCopyStaffHolidayLink = () => {
    const slug = activeVenue?.holiday_slug || '';
    const link = `${window.location.origin}/holidays?venue=${slug}`;
    navigator.clipboard.writeText(link);
    setCopiedStaffLink(true);
    setTimeout(() => setCopiedStaffLink(false), 2500);
  };

  const handleCopyPinPortalLink = () => {
    const slug = activeVenue?.holiday_slug || '';
    const link = `${window.location.origin}/userlogin?venue=${slug}`;
    navigator.clipboard.writeText(link);
    setCopiedPinLink(true);
    setTimeout(() => setCopiedPinLink(false), 2500);
  };

  const saveVenueSettingsToDb = async (patch) => {
    if (!supabase || !venueId) {
      return { ok: false, error: 'Database connection not active.' };
    }

    const { data: existingRow, error: fetchErr } = await supabase
      .from('venue_settings')
      .select('id')
      .eq('venue_id', venueId)
      .maybeSingle();

    if (fetchErr) {
      return { ok: false, error: fetchErr.message };
    }

    if (existingRow?.id) {
      const { error: updateErr } = await supabase
        .from('venue_settings')
        .update(patch)
        .eq('venue_id', venueId);

      if (updateErr) {
        return { ok: false, error: updateErr.message };
      }
    } else {
      const { error: insertErr } = await supabase
        .from('venue_settings')
        .insert({
          id: configRecordId,
          venue_id: venueId,
          presets_by_day: BLANK_PRESETS_BY_DAY,
          shift_categories: BLANK_CATEGORIES,
          shift_display_mode: 'TIME',
          ...patch
        });

      if (insertErr) {
        return { ok: false, error: insertErr.message };
      }
    }

    return { ok: true };
  };

  const fetchVenueStaffAndConfig = async () => {
    if (!supabase || !activeVenue) return;

    const { data: staffData } = await supabase
      .from('venue_staff')
      .select('*')
      .eq('venue_id', venueId)
      .order('display_order', { ascending: true });

    if (staffData) {
      setVenueStaffList(
        staffData.map((s) => ({
          ...s,
          availability: normalizeWeekAvailability(s.availability),
          skill_tier: s.skill_tier || 'standard',
          is_keyholder: Boolean(s.is_keyholder),
          qualified_categories: Array.isArray(s.qualified_categories) ? s.qualified_categories : []
        }))
      );
      setAvailabilityDirty(false);
    }

    const { data: configData } = await supabase
      .from('venue_settings')
      .select('*')
      .eq('venue_id', venueId)
      .maybeSingle();

    if (configData) {
      setPresetsByDay(configData.presets_by_day || BLANK_PRESETS_BY_DAY);
      setCategories(configData.shift_categories || BLANK_CATEGORIES);
      setShiftDisplayMode(configData.shift_display_mode || 'TIME');
      setBreakRules(configData.break_rules || DEFAULT_BREAK_RULES);
      setTargetLabourPct(
        configData.target_labour_pct !== null && configData.target_labour_pct !== undefined
          ? Number(configData.target_labour_pct)
          : 30.0
      );
      setShiftRules({
        ...DEFAULT_SHIFT_RULES,
        ...(configData.shift_rules || {}),
        openingHours: {
          ...DEFAULT_SHIFT_RULES.openingHours,
          ...(configData.shift_rules?.openingHours || {})
        }
      });
      setHolidayRules({
        ...DEFAULT_HOLIDAY_RULES,
        ...(configData.holiday_rules || {})
      });
      setPayrollRates({
        ...DEFAULT_PAYROLL_RATES,
        ...(configData.payroll_rates || {})
      });
      setBenchmarks(
        configData.standard_daily_hours && configData.standard_staff_count
          ? {
              hours: configData.standard_daily_hours,
              staffCount: configData.standard_staff_count
            }
          : BLANK_BENCHMARKS
      );
    } else {
      setPresetsByDay(BLANK_PRESETS_BY_DAY);
      setCategories(BLANK_CATEGORIES);
      setShiftDisplayMode('TIME');
      setBreakRules(DEFAULT_BREAK_RULES);
      setTargetLabourPct(30.0);
      setShiftRules(DEFAULT_SHIFT_RULES);
      setHolidayRules(DEFAULT_HOLIDAY_RULES);
      setPayrollRates(DEFAULT_PAYROLL_RATES);
      setBenchmarks(BLANK_BENCHMARKS);
    }

    setCategoriesDirty(false);
    setPresetsDirty(false);
  };

  const fetchHolidaysAndLocks = async () => {
    if (!supabase || !activeVenue) return;
    const { data: hData } = await supabase
      .from('holiday_requests')
      .select('*')
      .eq('venue_id', venueId)
      .order('created_at', { ascending: true });
    if (hData) setHolidayRequests(hData);

    const { data: actData } = await supabase
      .from('holiday_activity_log')
      .select('*')
      .eq('venue_id', venueId)
      .order('created_at', { ascending: false })
      .limit(50);
    if (actData) setActivityLogs(actData);

    const { data: lData } = await supabase
      .from('locked_dates')
      .select('*')
      .eq('venue_id', venueId)
      .order('date', { ascending: true });
    if (lData) setLockedDates(lData);
  };

  useEffect(() => {
    if (!activeVenue) return;
    fetchVenueStaffAndConfig();
    fetchHolidaysAndLocks();

    if (!supabase) return;
    const channel = supabase
      .channel(`realtime_venue_${venueId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'holiday_requests' }, () => fetchHolidaysAndLocks())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'locked_dates' }, () => fetchHolidaysAndLocks())
      .subscribe();

    return () => supabase.removeChannel(channel);
  }, [activeVenue, venueId]);

  useEffect(() => {
    if (!activeVenue) return;

    let isMounted = true;
    async function loadWeekData() {
      const modeKey = activeMode.toLowerCase();
      const recordId = `${venueId}_${currentViewWeek.weekId}_${modeKey}`;

      const local = localStorage.getItem(`nd_${recordId}`);
      let existingStaffShifts = {};
      let loadedGrossSales = BLANK_SALES;
      let loadedStatus = 'draft';

      if (local) {
        try {
          const parsed = JSON.parse(local);
          loadedGrossSales = parsed.grossSales || parsed.sales || BLANK_SALES;
          loadedStatus = parsed.status || 'draft';
          if (parsed.staff) {
            parsed.staff.forEach(s => {
              existingStaffShifts[s.id] = s.shifts;
            });
          }
        } catch (e) {
          console.error(e);
        }
      }

      const localProj = localStorage.getItem(`nd_${venueId}_${currentViewWeek.weekId}_projected`);
      let loadedProjected = localProj ? JSON.parse(localProj) : null;

      if (supabase) {
        try {
          const { data } = await supabase
            .from('rotas')
            .select('*')
            .eq('id', recordId)
            .maybeSingle();

          if (data && data.staff) {
            loadedGrossSales = data.sales || BLANK_SALES;
            loadedStatus = data.status || 'draft';
            data.staff.forEach(s => {
              existingStaffShifts[s.id] = s.shifts;
            });
          }

          const { data: projData } = await supabase
            .from('rotas')
            .select('*')
            .eq('id', `${venueId}_${currentViewWeek.weekId}_projected`)
            .maybeSingle();

          if (projData) {
            loadedProjected = projData;
          }
        } catch (e) {
          console.error(e);
        }
      }

      const activeWeekStaff = venueStaffList
        .filter(member => member.is_active !== false)
        .filter(member => !member.is_cover_only || existingStaffShifts[member.id])
        .map(member => ({
          id: member.id,
          name: member.name,
          phone: member.phone || '',
          email: member.email || '',
          hasPin: Boolean(member.pin_hash || member.pin_code),
          accessRole: member.access_role || 'user',
          skillTier: member.skill_tier || 'standard',
          isCoverOnly: member.is_cover_only || false,
          isKeyholder: Boolean(member.is_keyholder),
          qualifiedCategories: Array.isArray(member.qualified_categories) ? member.qualified_categories : [],
          availability: normalizeWeekAvailability(member.availability),
          isSalaried: member.is_salaried,
          annualSalary: Number(member.annual_salary) || 0,
          contractHours: Number(member.contract_hours) || 0,
          rate: Number(member.rate) || 13.00,
          targetWeeklyHours: Number(member.target_weekly_hours) || 35,
          onCostPct: member.on_cost_pct !== null && member.on_cost_pct !== undefined ? Number(member.on_cost_pct) : null,
          shifts: existingStaffShifts[member.id] || { ...BLANK_SHIFTS }
        }));

      if (isMounted) {
        setStaff(activeWeekStaff);
        setGrossSales(loadedGrossSales);
        setDraftStatus(loadedStatus);
        setProjectedComparisonData(loadedProjected);
        setSyncStatus('synced');
      }
    }

    loadWeekData();
    return () => {
      isMounted = false;
    };
  }, [activeVenue, venueId, activeMode, currentViewWeek.weekId, venueStaffList]);

  const persistChanges = async (newStaff, newGrossSales, newStatus) => {
    if (!activeVenue) return;
    const modeKey = activeMode.toLowerCase();
    const recordId = `${venueId}_${currentViewWeek.weekId}_${modeKey}`;
    const statusToSave = newStatus !== undefined ? newStatus : draftStatus;

    localStorage.setItem(`nd_${recordId}`, JSON.stringify({
      staff: newStaff,
      grossSales: newGrossSales,
      sales: newGrossSales,
      status: statusToSave
    }));

    if (modeKey === 'projected') {
      setProjectedComparisonData({
        id: recordId,
        venue_id: venueId,
        week_id: currentViewWeek.weekId,
        mode: 'projected',
        status: statusToSave,
        staff: newStaff,
        sales: newGrossSales
      });
    }

    if (!supabase) {
      setSyncStatus('offline');
      return;
    }

    setSyncStatus('saving');
    try {
      const { error } = await supabase.from('rotas').upsert({
        id: recordId,
        venue_id: venueId,
        week_id: currentViewWeek.weekId,
        mode: modeKey,
        status: statusToSave,
        staff: newStaff,
        sales: newGrossSales,
        updated_at: new Date().toISOString()
      }, { onConflict: 'id' });

      setSyncStatus(error ? 'offline' : 'synced');
    } catch {
      setSyncStatus('offline');
    }
  };

  const handleSwitchMode = (mode) => {
    setActiveMode(mode);
  };

  const navigateWeek = (direction) => {
    const next = new Date(activeDate.getFullYear(), activeDate.getMonth(), activeDate.getDate() + direction * 7);
    setActiveDate(next);
    setPickerMonthDate(next);
  };

  const clearEntireWeek = () => {
    if (isPublished) return;
    if (!window.confirm(`Clear all shifts for ${currentViewWeek.weekId}?`)) return;
    const cleanStaff = staff.map(m => ({ ...m, shifts: { ...BLANK_SHIFTS } }));
    setStaff(cleanStaff);
    persistChanges(cleanStaff, grossSales, draftStatus);
  };

  const togglePublishedStatus = () => {
    const nextStatus = isPublished ? 'draft' : 'published';
    setDraftStatus(nextStatus);
    persistChanges(staff, grossSales, nextStatus);
  };

  const handleJumpToHolidayWeek = (startDateStr) => {
    const target = parseLocalDate(startDateStr);
    setActiveDate(target);
    setPickerMonthDate(target);
    setActiveMode('PROJECTED');
    setShowGmPortal(false);
  };

  const getStaffHolidayDetails = (staffId, isoDate) => {
    const activeReqs = holidayRequests.filter(r => r.status !== 'rejected');
    const myReq = activeReqs.find(req => {
      return (
        req.staff_id.toLowerCase() === staffId.toLowerCase() &&
        isoDate >= req.start_date &&
        isoDate <= req.end_date
      );
    });

    if (!myReq) return null;

    const allOnThisDate = activeReqs
      .filter(req => isoDate >= req.start_date && isoDate <= req.end_date)
      .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));

    const queuePosition = allOnThisDate.findIndex(r => r.id === myReq.id) + 1;
    const totalClashes = allOnThisDate.length;

    return {
      ...myReq,
      queuePosition,
      totalClashes,
      isFirst: queuePosition === 1
    };
  };

  const calculations = useMemo(() => {
    let totalWeeklyHours = 0;
    let totalGrossWage = 0;
    let totalNi = 0;
    let totalPension = 0;
    let totalHolidayAccrual = 0;
    let totalEmployerCost = 0;
    const targetPct = Number(targetLabourPct) || 30.0;

    const staffStats = staff.map(member => {
      let paidHours = 0;
      let rawHoursTotal = 0;
      let shiftsCount = 0;
      let paidHolidayCount = 0;

      currentViewWeek.daysArray.forEach(d => {
        const holiday = getStaffHolidayDetails(member.id, d.isoDate);
        const s = member.shifts[d.key];
        if (!holiday && s && s.isPaidHoliday) {
          paidHolidayCount++;
          return;
        }
        const breakdown = getShiftHoursBreakdown(s, breakRules, member.isSalaried);
        if (!holiday && s && !isNonWorkedMarker(s)) {
          paidHours += breakdown.paidHours;
          rawHoursTotal += breakdown.rawHours;
          shiftsCount++;
        }
      });

      paidHours = Math.round(paidHours * 100) / 100;
      const payroll = computeMemberPayroll(member, paidHours, payrollRates);

      totalWeeklyHours += paidHours;
      totalGrossWage += payroll.gross;
      totalNi += payroll.ni;
      totalPension += payroll.pension;
      totalHolidayAccrual += payroll.holiday;
      totalEmployerCost += payroll.totalCost;

      const targetHours = member.targetWeeklyHours || 35;
      const isOverStandard = paidHours > targetHours;
      const hoursDiff = Math.round((paidHours - targetHours) * 10) / 10;

      return {
        ...member,
        totalHours: paidHours,
        rawHoursTotal,
        paidHolidayCount,
        targetHours,
        isOverStandard,
        hoursDiff,
        shiftsCount,
        ...payroll
      };
    });

    totalWeeklyHours = Math.round(totalWeeklyHours * 100) / 100;
    const totalWeeklyGrossSales = Object.values(grossSales).reduce((a, b) => a + (Number(b) || 0), 0);
    const totalWeeklyNetSales = totalWeeklyGrossSales / 1.20;

    const rawWagePct = totalWeeklyNetSales > 0 ? (totalGrossWage / totalWeeklyNetSales) * 100 : 0;
    const overallLabourPct = totalWeeklyNetSales > 0 ? (totalEmployerCost / totalWeeklyNetSales) * 100 : 0;
    const achievedNetMarginPct = totalWeeklyNetSales > 0 ? 100 - overallLabourPct : 0;
    const breakEvenNetSales = totalEmployerCost > 0 && targetPct > 0 ? totalEmployerCost / (targetPct / 100) : 0;
    const breakEvenGrossSales = breakEvenNetSales * 1.20;

    const dailyMetrics = {};
    currentViewWeek.daysArray.forEach(d => {
      let dayHours = 0;
      let dayStaffCount = 0;
      let dayExactCost = 0;

      staffStats.forEach(m => {
        const holiday = getStaffHolidayDetails(m.id, d.isoDate);
        const s = m.shifts[d.key];
        const breakdown = getShiftHoursBreakdown(s, breakRules, m.isSalaried);
        if (!holiday && s && !isNonWorkedMarker(s)) {
          dayHours += breakdown.paidHours;
          dayStaffCount++;
          const hourlyLoadedRate = m.totalHours > 0 ? m.totalCost / m.totalHours : m.effectiveRate;
          dayExactCost += breakdown.paidHours * hourlyLoadedRate;
        }
      });

      dayHours = Math.round(dayHours * 100) / 100;
      const dayGross = Number(grossSales[d.key]) || 0;
      const dayNet = dayGross / 1.20;
      const dayLabourPct = dayNet > 0 ? (dayExactCost / dayNet) * 100 : 0;
      const dayRplh = dayHours > 0 ? dayNet / dayHours : 0;

      const targetDayHours = benchmarks.hours[d.key] || 0;
      const targetDayStaff = benchmarks.staffCount[d.key] || 0;
      const isHoursOver = targetDayHours > 0 && dayHours > targetDayHours;
      const isStaffOver = targetDayStaff > 0 && dayStaffCount > targetDayStaff;

      dailyMetrics[d.key] = {
        hours: dayHours,
        staffCount: dayStaffCount,
        targetHours: targetDayHours,
        targetStaff: targetDayStaff,
        isHoursOver,
        isStaffOver,
        hoursOverDiff: dayHours - targetDayHours,
        cost: dayExactCost,
        grossSales: dayGross,
        netSales: dayNet,
        labourPct: dayLabourPct,
        rplh: dayRplh,
      };
    });

    return {
      staffStats,
      totalWeeklyHours,
      totalGrossWage,
      totalNi,
      totalPension,
      totalHolidayAccrual,
      totalEmployerCost,
      totalWeeklyGrossSales,
      totalWeeklyNetSales,
      rawWagePct,
      overallLabourPct,
      achievedNetMarginPct,
      breakEvenNetSales,
      breakEvenGrossSales,
      dailyMetrics,
      targetPct
    };
  }, [staff, grossSales, currentViewWeek, holidayRequests, benchmarks, breakRules, payrollRates, targetLabourPct]);

  const projectedSummary = useMemo(() => {
    if (!projectedComparisonData) return null;

    let totalHours = 0;
    let totalGrossWage = 0;
    let totalNi = 0;
    let totalPension = 0;
    let totalHolidayAccrual = 0;
    let totalEmployerCost = 0;
    const perStaff = {};

    (projectedComparisonData.staff || []).forEach((ps) => {
      const liveMeta = venueStaffList.find((v) => v.id === ps.id);
      const isSal = liveMeta ? liveMeta.is_salaried : ps.isSalaried;

      let pHrs = 0;
      currentViewWeek.daysArray.forEach((d) => {
        const holiday = getStaffHolidayDetails(ps.id, d.isoDate);
        const sh = (ps.shifts || {})[d.key];
        if (!holiday && sh && !isNonWorkedMarker(sh)) {
          pHrs += getShiftHoursBreakdown(sh, breakRules, isSal).paidHours;
        }
      });

      pHrs = Math.round(pHrs * 100) / 100;
      const mergedMember = {
        ...ps,
        isSalaried: isSal,
        annualSalary: liveMeta ? Number(liveMeta.annual_salary) : ps.annualSalary,
        contractHours: liveMeta ? Number(liveMeta.contract_hours) : ps.contractHours,
        rate: liveMeta ? Number(liveMeta.rate) : ps.rate,
        isCoverOnly: liveMeta ? liveMeta.is_cover_only : ps.isCoverOnly,
        onCostPct: liveMeta ? liveMeta.on_cost_pct : ps.onCostPct
      };

      const payroll = computeMemberPayroll(mergedMember, pHrs, payrollRates);
      totalHours += pHrs;
      totalGrossWage += payroll.gross;
      totalNi += payroll.ni;
      totalPension += payroll.pension;
      totalHolidayAccrual += payroll.holiday;
      totalEmployerCost += payroll.totalCost;

      perStaff[ps.id] = {
        id: ps.id,
        name: ps.name,
        hours: pHrs,
        ...payroll
      };
    });

    const projGrossSales = Object.values(projectedComparisonData.sales || {}).reduce((a, b) => a + (Number(b) || 0), 0);
    const projNetSales = projGrossSales / 1.20;
    const projLabourPct = projNetSales > 0 ? (totalEmployerCost / projNetSales) * 100 : 0;
    const projMarginPct = projNetSales > 0 ? 100 - projLabourPct : 0;

    return {
      totalHours: Math.round(totalHours * 100) / 100,
      totalGrossWage,
      totalNi,
      totalPension,
      totalHolidayAccrual,
      totalEmployerCost,
      projGrossSales,
      projNetSales,
      projLabourPct,
      projMarginPct,
      perStaff
    };
  }, [projectedComparisonData, currentViewWeek, holidayRequests, venueStaffList, breakRules, payrollRates]);

  const updateShift = async (staffId, dayKey, shiftData) => {
    if (isPublished) return;
    const targetMember = staff.find((m) => m.id === staffId);

    const availWarning = getShiftAvailabilityWarning(targetMember, dayKey, shiftData);
    if (availWarning && !window.confirm(availWarning)) {
      return;
    }

    const updated = staff.map(m => {
      if (m.id !== staffId) return m;
      return {
        ...m,
        shifts: {
          ...m.shifts,
          [dayKey]: shiftData,
        }
      };
    });
    setStaff(updated);
    setActiveCell(null);

    const modeKey = activeMode.toLowerCase();
    const recordId = `${venueId}_${currentViewWeek.weekId}_${modeKey}`;
    localStorage.setItem(`nd_${recordId}`, JSON.stringify({
      staff: updated,
      grossSales,
      sales: grossSales,
      status: draftStatus
    }));

    if (modeKey === 'projected') {
      setProjectedComparisonData({
        id: recordId,
        venue_id: venueId,
        week_id: currentViewWeek.weekId,
        mode: 'projected',
        status: draftStatus,
        staff: updated,
        sales: grossSales
      });
    }

    if (!supabase) {
      setSyncStatus('offline');
      return;
    }

    setSyncStatus('saving');
    const { error } = await supabase.rpc('patch_rota_shift', {
      p_venue_id: venueId,
      p_week_id: currentViewWeek.weekId,
      p_mode: modeKey,
      p_staff_id: staffId,
      p_staff_name: targetMember?.name || '',
      p_day_key: dayKey,
      p_shift: shiftData,
      p_pin: null
    });
    setSyncStatus(error ? 'offline' : 'synced');
  };

  // One-tap sick-call cover finder for the currently selected cell
  const coverCandidatesForActiveCell = useMemo(() => {
    if (!activeCell) return [];
    const { staffId, dayKey } = activeCell;
    const dayObj = currentViewWeek.daysArray.find((d) => d.key === dayKey);
    const currentMember = staff.find((s) => s.id === staffId);
    const existingShift = currentMember?.shifts?.[dayKey];

    const shiftToCover =
      existingShift && !isNonWorkedMarker(existingShift) && existingShift.start && existingShift.end
        ? existingShift
        : { start: customStart, end: customEnd, categoryId: customCategory || 'DEFAULT' };

    const allCandidates = venueStaffList
      .filter((m) => m.is_active !== false && m.id !== staffId)
      .map((m) => {
        const onGrid = staff.find((s) => s.id === m.id);
        const gridShift = onGrid?.shifts?.[dayKey];
        const isAlreadyWorkingToday = gridShift && !gridShift.isOff;
        const onHoliday = dayObj
          ? holidayRequests.some(
              (r) =>
                r.status !== 'rejected' &&
                r.staff_id === m.id &&
                dayObj.isoDate >= r.start_date &&
                dayObj.isoDate <= r.end_date
            )
          : false;
        const normalizedMember = {
          ...m,
          availability: normalizeWeekAvailability(m.availability)
        };
        const availOk = isShiftWithinAvailability(
          normalizedMember,
          dayKey,
          shiftToCover.start,
          shiftToCover.end
        ).ok;

        return {
          member: normalizedMember,
          onGrid,
          isAlreadyWorkingToday,
          onHoliday,
          availOk,
          shiftToCover
        };
      })
      .filter((c) => !c.isAlreadyWorkingToday && !c.onHoliday && c.availOk)
      .sort((a, b) => Number(b.member.is_cover_only) - Number(a.member.is_cover_only));

    return allCandidates;
  }, [activeCell, currentViewWeek, staff, venueStaffList, holidayRequests, customStart, customEnd, customCategory]);

  const handleAssignCoverForActiveCell = async (candidate) => {
    if (!activeCell || isPublished) return;
    const { staffId, dayKey } = activeCell;
    const { member, onGrid, shiftToCover } = candidate;

    // 1. Clear the original worker's shift to OFF
    let nextStaffList = staff.map((m) =>
      m.id === staffId ? { ...m, shifts: { ...m.shifts, [dayKey]: { label: 'Set OFF', isOff: true } } } : m
    );

    // 2. If cover candidate isn't on this week's grid yet (e.g. Cover Pool), add them
    if (!onGrid) {
      nextStaffList.push({
        id: member.id,
        name: member.name,
        phone: member.phone || '',
        email: member.email || '',
        isCoverOnly: Boolean(member.is_cover_only),
        isKeyholder: Boolean(member.is_keyholder),
        skillTier: member.skill_tier || 'standard',
        qualifiedCategories: Array.isArray(member.qualified_categories) ? member.qualified_categories : [],
        availability: member.availability,
        isSalaried: Boolean(member.is_salaried),
        annualSalary: Number(member.annual_salary) || 0,
        contractHours: Number(member.contract_hours) || 0,
        rate: Number(member.rate) || 13.0,
        targetWeeklyHours: Number(member.target_weekly_hours) || 8,
        onCostPct: member.on_cost_pct !== null && member.on_cost_pct !== undefined ? Number(member.on_cost_pct) : null,
        shifts: { ...BLANK_SHIFTS, [dayKey]: shiftToCover }
      });
    } else {
      nextStaffList = nextStaffList.map((m) =>
        m.id === member.id ? { ...m, shifts: { ...m.shifts, [dayKey]: shiftToCover } } : m
      );
    }

    setStaff(nextStaffList);
    setActiveCell(null);
    await persistChanges(nextStaffList, grossSales, draftStatus);
  };

  const updateDailySales = async (dayKey, rawVal) => {
    if (isPublished) return;
    const updated = { ...grossSales, [dayKey]: rawVal };
    setGrossSales(updated);

    const modeKey = activeMode.toLowerCase();
    const recordId = `${venueId}_${currentViewWeek.weekId}_${modeKey}`;
    localStorage.setItem(`nd_${recordId}`, JSON.stringify({
      staff,
      grossSales: updated,
      sales: updated,
      status: draftStatus
    }));

    if (!supabase) {
      setSyncStatus('offline');
      return;
    }

    setSyncStatus('saving');
    const { error } = await supabase.rpc('patch_rota_sales', {
      p_venue_id: venueId,
      p_week_id: currentViewWeek.weekId,
      p_mode: modeKey,
      p_day_key: dayKey,
      p_amount: Number(rawVal) || 0,
      p_pin: null
    });
    setSyncStatus(error ? 'offline' : 'synced');
  };

  const applyCustomShift = () => {
    if (!activeCell || isPublished) return;
    updateShift(activeCell.staffId, activeCell.dayKey, {
      start: customStart,
      end: customEnd,
      categoryId: customCategory || 'DEFAULT'
    });
  };

  const getCategoryConfig = (catId) => {
    if (!catId || catId === 'DEFAULT') return PALE_BLUE_DEFAULT_CATEGORY;
    return categories.find(c => c.id === catId) || PALE_BLUE_DEFAULT_CATEGORY;
  };

  const getShiftCardDisplayText = (shift) => {
    if (!shift) return '';
    if (shift.isUnpaidLeave) return 'Unpaid Leave';
    if (shift.isSsp) return 'SSP 🤒';
    if (shift.isPaidHoliday) return 'Paid Holiday';
    if (shiftDisplayMode === 'LABEL' && shift.label) {
      return shift.label;
    }
    return `${format12Hour(shift.start)} – ${format12Hour(shift.end)}`;
  };

  const activeCellPresets = useMemo(() => {
    if (!activeCell) return presetsByDay.default || [];
    const dayKey = activeCell.dayKey;
    return presetsByDay[dayKey] || presetsByDay.default || [];
  }, [activeCell, presetsByDay]);

  const handleAddCoverToThisWeek = (coverMember) => {
    if (staff.some(s => s.id === coverMember.id)) {
      alert(`${coverMember.name} is already on this week's rota grid.`);
      return;
    }
    const newEntry = {
      id: coverMember.id,
      name: coverMember.name,
      phone: coverMember.phone || '',
      email: coverMember.email || '',
      isCoverOnly: true,
      skillTier: coverMember.skill_tier || 'standard',
      isKeyholder: Boolean(coverMember.is_keyholder),
      qualifiedCategories: Array.isArray(coverMember.qualified_categories) ? coverMember.qualified_categories : [],
      availability: normalizeWeekAvailability(coverMember.availability),
      isSalaried: false,
      annualSalary: 0,
      contractHours: 0,
      rate: Number(coverMember.rate) || 13.00,
      targetWeeklyHours: Number(coverMember.target_weekly_hours) || 8,
      onCostPct: coverMember.on_cost_pct !== null && coverMember.on_cost_pct !== undefined ? Number(coverMember.on_cost_pct) : null,
      shifts: { ...BLANK_SHIFTS }
    };
    const updated = [...staff, newEntry];
    setStaff(updated);
    persistChanges(updated, grossSales, draftStatus);
    setShowSettings(false);
  };

  const handleApplyAiDraft = (draftStaffList) => {
    if (isPublished) return;
    const merged = staff.map((currentM) => {
      const match = draftStaffList.find((d) => d.id === currentM.id);
      return match ? { ...currentM, shifts: match.shifts } : currentM;
    });
    setStaff(merged);
    persistChanges(merged, grossSales, draftStatus);
  };

  const handleExportExcel = (type) => {
    setIsExporting(true);
    try {
      const rows = [];
      const vName = activeVenue?.venue_name || 'Venue';
      rows.push([`${vName} - ${currentViewWeek.weekId} (${activeMode}) - ${type}`]);
      rows.push(['Operational management estimate only — verify statutory deductions in payroll software.']);
      rows.push([]);

      rows.push([
        'Team Member',
        ...currentViewWeek.daysArray.map((d) => `${d.label} ${d.date} ${d.month}`),
        'Weekly Paid Hours'
      ]);

      staff.forEach((member) => {
        const stat = calculations.staffStats.find((s) => s.id === member.id);
        const dayVals = currentViewWeek.daysArray.map((day) => {
          const hol = getStaffHolidayDetails(member.id, day.isoDate);
          const sh = member.shifts[day.key];
          if (hol) return `Holiday (${hol.status})`;
          if (sh?.isPaidHoliday) return 'Paid Holiday';
          if (sh?.isUnpaidLeave) return 'Unpaid Leave';
          if (sh?.isSsp) return 'SSP (Sick)';
          if (!sh || sh.isOff) return 'OFF';
          return getShiftCardDisplayText(sh);
        });
        rows.push([member.name, ...dayVals, stat?.totalHours || 0]);
      });

      if (type !== 'STAFF') {
        rows.push([]);
        rows.push([
          'Daily Paid Hours',
          ...currentViewWeek.daysArray.map((d) => calculations.dailyMetrics[d.key].hours),
          calculations.totalWeeklyHours
        ]);
        rows.push([
          'Gross Takings (GBP)',
          ...currentViewWeek.daysArray.map((d) => calculations.dailyMetrics[d.key].grossSales.toFixed(2)),
          calculations.totalWeeklyGrossSales.toFixed(2)
        ]);
        rows.push([
          'Net Sales (GBP)',
          ...currentViewWeek.daysArray.map((d) => calculations.dailyMetrics[d.key].netSales.toFixed(2)),
          calculations.totalWeeklyNetSales.toFixed(2)
        ]);
        rows.push([
          'Loaded Labour %',
          ...currentViewWeek.daysArray.map((d) => `${calculations.dailyMetrics[d.key].labourPct.toFixed(1)}%`),
          `${calculations.overallLabourPct.toFixed(1)}%`
        ]);

        rows.push([]);
        rows.push(['PAYROLL BREAKDOWN']);
        rows.push(['Staff', 'Paid Hours', 'Hourly Rate', 'Base Pay', 'ER NI', 'Pension', 'Holiday Accrual', 'Basis', 'Total Employer Cost']);
        calculations.staffStats.forEach((s) => {
          rows.push([
            s.name,
            s.totalHours,
            s.effectiveRate.toFixed(2),
            s.gross.toFixed(2),
            s.ni.toFixed(2),
            s.pension.toFixed(2),
            s.holiday.toFixed(2),
            s.basisLabel,
            s.totalCost.toFixed(2)
          ]);
        });
        rows.push([
          'TOTALS',
          calculations.totalWeeklyHours,
          '',
          calculations.totalGrossWage.toFixed(2),
          calculations.totalNi.toFixed(2),
          calculations.totalPension.toFixed(2),
          calculations.totalHolidayAccrual.toFixed(2),
          '',
          calculations.totalEmployerCost.toFixed(2)
        ]);
      }

      if (type === 'VARIANCE_REPORT' && projectedSummary) {
        rows.push([]);
        rows.push(['ACTUAL VS PROJECTED VARIANCE']);
        rows.push(['Metric', 'Projected', 'Actual', 'Variance']);
        rows.push([
          'Gross Takings',
          projectedSummary.projGrossSales.toFixed(2),
          calculations.totalWeeklyGrossSales.toFixed(2),
          (calculations.totalWeeklyGrossSales - projectedSummary.projGrossSales).toFixed(2)
        ]);
        rows.push([
          'Net Sales',
          projectedSummary.projNetSales.toFixed(2),
          calculations.totalWeeklyNetSales.toFixed(2),
          (calculations.totalWeeklyNetSales - projectedSummary.projNetSales).toFixed(2)
        ]);
        rows.push([
          'Total Loaded Labour Cost',
          projectedSummary.totalEmployerCost.toFixed(2),
          calculations.totalEmployerCost.toFixed(2),
          (calculations.totalEmployerCost - projectedSummary.totalEmployerCost).toFixed(2)
        ]);
      }

      const csvContent = rows
        .map((r) => r.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(','))
        .join('\n');

      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${venueId}-${activeMode}-${currentViewWeek.weekId}-${type}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setIsExporting(false);
      setShowDownloadModal(false);
    }
  };

  const handleExportPdf = (type) => {
    setIsExporting(true);

    try {
      const pdf = new jsPDF({
        orientation: 'landscape',
        unit: 'mm',
        format: 'a4'
      });

      const pageWidth = 297;
      const pageHeight = 210;
      const margin = 12;
      const contentWidth = pageWidth - margin * 2;
      const bottomLimit = pageHeight - margin;

      const hexToRgb = (hex) => {
        const clean = (hex || '#3B82F6').replace('#', '');
        const bigint = parseInt(clean, 16);
        return [(bigint >> 16) & 255, (bigint >> 8) & 255, bigint & 255];
      };

      const weekRangeStr = `${currentViewWeek.daysArray[0].date} ${currentViewWeek.daysArray[0].month} – ${currentViewWeek.daysArray[6].date} ${currentViewWeek.daysArray[6].month} ${currentViewWeek.year}`;
      const vNameUpper = (activeVenue?.venue_name || 'VENUE').toUpperCase();

      const staffColW = 35;
      const dayColW = (contentWidth - staffColW) / 7;
      const headerH = 10;
      const rowH = staff.length > 14 ? 9.5 : 11.5;

      const drawBanner = (subtitle) => {
        pdf.setFillColor(15, 23, 42);
        pdf.roundedRect(margin, margin, contentWidth, 15, 2, 2, 'F');
        pdf.setTextColor(255, 255, 255);
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(12);
        pdf.text(`${vNameUpper}  |  ${currentViewWeek.weekId} (${activeMode})`, margin + 5, margin + 6.5);
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(8);
        pdf.setTextColor(203, 213, 225);
        pdf.text(subtitle, margin + 5, margin + 11.8);
        return margin + 19;
      };

      const drawRotaTableHeader = (yPos) => {
        pdf.setFillColor(241, 245, 249);
        pdf.setDrawColor(203, 213, 225);
        pdf.rect(margin, yPos, contentWidth, headerH, 'FD');

        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(8);
        pdf.setTextColor(71, 85, 105);
        pdf.text('TEAM MEMBER', margin + 3, yPos + 6.5);

        currentViewWeek.daysArray.forEach((day, idx) => {
          const x = margin + staffColW + idx * dayColW;
          pdf.line(x, yPos, x, yPos + headerH);
          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(7.5);
          pdf.setTextColor(100, 116, 139);
          pdf.text(day.label, x + 3, yPos + 4.2);

          pdf.setFontSize(8.5);
          pdf.setTextColor(15, 23, 42);
          pdf.text(`${day.date} ${day.month}`, x + 3, yPos + 8.5);
        });

        return yPos + headerH;
      };

      let curY = drawBanner(
        type === 'STAFF'
          ? `Staff Floor Schedule  •  ${weekRangeStr}`
          : type === 'VARIANCE_REPORT'
          ? `Actual Financial Breakdown & Projected Comparison  •  ${weekRangeStr}`
          : `Complete Commercial Rota & Itemized Payroll Breakdown  •  ${weekRangeStr}`
      );
      curY = drawRotaTableHeader(curY);

      staff.forEach((member) => {
        if (curY + rowH > bottomLimit - 6) {
          pdf.addPage();
          curY = drawBanner(`${vNameUpper}  |  ${currentViewWeek.weekId} (Continued)  •  ${weekRangeStr}`);
          curY = drawRotaTableHeader(curY);
        }

        const stat = calculations.staffStats.find((s) => s.id === member.id);

        pdf.setFillColor(255, 255, 255);
        pdf.setDrawColor(226, 232, 240);
        pdf.rect(margin, curY, contentWidth, rowH, 'FD');

        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(8.5);
        pdf.setTextColor(15, 23, 42);
        pdf.text(member.name, margin + 3, curY + rowH * 0.46);

        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(6.8);
        pdf.setTextColor(100, 116, 139);
        pdf.text(`${stat?.shiftsCount || 0} sh • ${stat?.totalHours || 0}h`, margin + 3, curY + rowH * 0.82);

        currentViewWeek.daysArray.forEach((day, idx) => {
          const x = margin + staffColW + idx * dayColW;
          pdf.line(x, curY, x, curY + rowH);

          const holiday = getStaffHolidayDetails(member.id, day.isoDate);
          const shift = member.shifts[day.key];
          const isOff = !shift || shift.isOff;

          if (holiday) {
            const isApp = holiday.status === 'approved';
            pdf.setFillColor(isApp ? 236 : 255, isApp ? 253 : 251, isApp ? 245 : 235);
            pdf.roundedRect(x + 1.5, curY + 1, dayColW - 3, rowH - 2, 1.2, 1.2, 'F');
            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(7.2);
            pdf.setTextColor(isApp ? 6 : 146, isApp ? 95 : 64, isApp ? 70 : 14);
            pdf.text(`Holiday (${isApp ? 'APPR' : 'PEND'})`, x + 3, curY + rowH * 0.62);
          } else if (shift?.isPaidHoliday) {
            pdf.setFillColor(240, 249, 255);
            pdf.roundedRect(x + 1.5, curY + 1, dayColW - 3, rowH - 2, 1.2, 1.2, 'F');
            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(7.2);
            pdf.setTextColor(12, 74, 110);
            pdf.text('Paid Holiday', x + 3, curY + rowH * 0.62);
          } else if (shift?.isUnpaidLeave) {
            pdf.setFillColor(248, 250, 252);
            pdf.roundedRect(x + 1.5, curY + 1, dayColW - 3, rowH - 2, 1.2, 1.2, 'F');
            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(7.2);
            pdf.setTextColor(71, 85, 105);
            pdf.text('Unpaid Leave', x + 3, curY + rowH * 0.62);
          } else if (shift?.isSsp) {
            pdf.setFillColor(254, 242, 242);
            pdf.roundedRect(x + 1.5, curY + 1, dayColW - 3, rowH - 2, 1.2, 1.2, 'F');
            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(7.2);
            pdf.setTextColor(153, 27, 27);
            pdf.text('SSP (Sick)', x + 3, curY + rowH * 0.62);
          } else if (isOff) {
            pdf.setFont('helvetica', 'normal');
            pdf.setFontSize(7.5);
            pdf.setTextColor(148, 163, 184);
            pdf.text('OFF', x + dayColW / 2 - 3, curY + rowH * 0.62);
          } else {
            const cat = getCategoryConfig(shift.categoryId);
            const [r, g, b] = hexToRgb(cat.color);
            const breakdown = getShiftHoursBreakdown(shift, breakRules, member.isSalaried);

            pdf.setFillColor(239, 246, 255);
            pdf.roundedRect(x + 1.5, curY + 1, dayColW - 3, rowH - 2, 1.2, 1.2, 'F');
            pdf.setFillColor(r, g, b);
            pdf.rect(x + 1.5, curY + 1, 1.3, rowH - 2, 'F');

            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(7.5);
            pdf.setTextColor(15, 23, 42);
            pdf.text(getShiftCardDisplayText(shift), x + 4, curY + rowH * 0.48);

            pdf.setFont('helvetica', 'normal');
            pdf.setFontSize(6.3);
            pdf.setTextColor(100, 116, 139);
            const brkNote = breakdown.breakMinutes > 0 ? ` (${breakdown.breakMinutes}m brk)` : '';
            pdf.text(`${breakdown.paidHours}h${brkNote}`, x + 4, curY + rowH * 0.84);
          }
        });

        curY += rowH;
      });

      if (type === 'FINANCIAL' || type === 'VARIANCE_REPORT') {
        if (curY + 26 > bottomLimit) {
          pdf.addPage();
          curY = margin;
        }

        const kpiRows = [
          {
            label: 'Daily Paid Hours',
            values: currentViewWeek.daysArray.map((d) => `${calculations.dailyMetrics[d.key].hours}h`)
          },
          {
            label: 'Gross Takings',
            values: currentViewWeek.daysArray.map((d) => `£${calculations.dailyMetrics[d.key].grossSales.toFixed(0)}`)
          },
          {
            label: 'Net Sales',
            values: currentViewWeek.daysArray.map((d) => `£${calculations.dailyMetrics[d.key].netSales.toFixed(0)}`)
          },
          {
            label: 'Loaded Labour %',
            values: currentViewWeek.daysArray.map((d) =>
              calculations.dailyMetrics[d.key].labourPct > 0
                ? `${calculations.dailyMetrics[d.key].labourPct.toFixed(1)}%`
                : '—'
            )
          }
        ];

        kpiRows.forEach((row) => {
          pdf.setFillColor(248, 250, 252);
          pdf.setDrawColor(226, 232, 240);
          pdf.rect(margin, curY, contentWidth, 5.8, 'FD');

          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(6.6);
          pdf.setTextColor(71, 85, 105);
          pdf.text(row.label.toUpperCase(), margin + 3, curY + 3.9);

          row.values.forEach((val, idx) => {
            const x = margin + staffColW + idx * dayColW;
            pdf.line(x, curY, x, curY + 5.8);
            pdf.setTextColor(15, 23, 42);
            pdf.text(val, x + 3, curY + 3.9);
          });
          curY += 5.8;
        });

        curY += 5;

        if (curY + 32 > bottomLimit) {
          pdf.addPage();
          curY = margin;
        }

        const boxW = (contentWidth - 9) / 4;
        const summaryBoxes = [
          {
            title: 'GROSS TAKINGS (INC VAT)',
            value: `£${calculations.totalWeeklyGrossSales.toFixed(2)}`,
            sub: `VAT: £${(calculations.totalWeeklyGrossSales - calculations.totalWeeklyNetSales).toFixed(2)}`
          },
          {
            title: 'NET SALES (EX VAT)',
            value: `£${calculations.totalWeeklyNetSales.toFixed(2)}`,
            sub: `${calculations.targetPct.toFixed(0)}% Break-Even: £${calculations.breakEvenGrossSales.toFixed(0)} Gross`
          },
          {
            title: 'BASE PAY vs. LOADED LABOUR',
            value: `£${calculations.totalEmployerCost.toFixed(2)}`,
            sub: `Base: £${calculations.totalGrossWage.toFixed(2)} (${calculations.rawWagePct.toFixed(1)}%)`
          },
          {
            title: 'LOADED LABOUR % / MARGIN',
            value: `${calculations.overallLabourPct.toFixed(1)}% Loaded`,
            sub: `Net Margin Achieved: ${calculations.achievedNetMarginPct.toFixed(1)}%`
          }
        ];

        summaryBoxes.forEach((box, idx) => {
          const bx = margin + idx * (boxW + 3);
          pdf.setFillColor(248, 250, 252);
          pdf.setDrawColor(203, 213, 225);
          pdf.roundedRect(bx, curY, boxW, 15, 1.5, 1.5, 'FD');

          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(6.5);
          pdf.setTextColor(100, 116, 139);
          pdf.text(box.title, bx + 3, curY + 4.2);

          pdf.setFontSize(10);
          pdf.setTextColor(15, 23, 42);
          pdf.text(box.value, bx + 3, curY + 9.8);

          pdf.setFont('helvetica', 'normal');
          pdf.setFontSize(6.3);
          pdf.setTextColor(71, 85, 105);
          pdf.text(box.sub, bx + 3, curY + 13.5);
        });

        curY += 19;

        const pCols = [
          { label: 'STAFF', w: 42 },
          { label: 'PAID HRS', w: 20 },
          { label: 'RATE', w: 24 },
          { label: 'BASE PAY', w: 32 },
          { label: 'ER NI', w: 28 },
          { label: 'PENSION', w: 28 },
          { label: 'HOLIDAY ACCRUAL', w: 34 },
          { label: 'RULE / BASIS', w: 33 },
          { label: 'TOTAL COST', w: contentWidth - 241 }
        ];

        const drawPayrollHeader = (yPos, continued = false) => {
          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(8.5);
          pdf.setTextColor(15, 23, 42);
          pdf.text(
            continued
              ? 'ITEMIZED COMMERCIAL PAYROLL BREAKDOWN (CONTINUED)'
              : 'ITEMIZED COMMERCIAL PAYROLL BREAKDOWN BY EMPLOYEE & CATEGORY',
            margin,
            yPos + 2.5
          );
          const nextY = yPos + 4.5;
          pdf.setFillColor(15, 23, 42);
          pdf.rect(margin, nextY, contentWidth, 6, 'F');
          pdf.setFontSize(6.2);
          pdf.setTextColor(255, 255, 255);
          let px = margin;
          pCols.forEach((col) => {
            pdf.text(col.label, px + 2, nextY + 4);
            px += col.w;
          });
          return nextY + 6;
        };

        if (curY + 18 > bottomLimit) {
          pdf.addPage();
          curY = margin;
        }
        curY = drawPayrollHeader(curY, false);

        calculations.staffStats.forEach((s) => {
          if (curY + 6 > bottomLimit) {
            pdf.addPage();
            curY = drawPayrollHeader(margin, true);
          }

          pdf.setFillColor(255, 255, 255);
          pdf.setDrawColor(226, 232, 240);
          pdf.rect(margin, curY, contentWidth, 5.6, 'FD');

          pdf.setFont('helvetica', 'normal');
          pdf.setFontSize(7.2);
          pdf.setTextColor(30, 41, 59);

          const rowVals = [
            s.name,
            `${s.totalHours}h`,
            `£${s.effectiveRate.toFixed(2)}`,
            `£${s.gross.toFixed(2)}`,
            `£${s.ni.toFixed(2)}`,
            `£${s.pension.toFixed(2)}`,
            `£${s.holiday.toFixed(2)}`,
            s.basisLabel,
            `£${s.totalCost.toFixed(2)}`
          ];

          let rx = margin;
          rowVals.forEach((val, idx) => {
            if (idx === 0 || idx === 8) pdf.setFont('helvetica', 'bold');
            else pdf.setFont('helvetica', 'normal');
            pdf.text(val, rx + 2, curY + 3.9);
            rx += pCols[idx].w;
          });
          curY += 5.6;
        });

        if (curY + 7 > bottomLimit) {
          pdf.addPage();
          curY = drawPayrollHeader(margin, true);
        }

        pdf.setFillColor(241, 245, 249);
        pdf.rect(margin, curY, contentWidth, 6.6, 'FD');
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(7.3);
        pdf.setTextColor(15, 23, 42);

        const totVals = [
          'CATEGORY TOTALS',
          `${calculations.totalWeeklyHours}h`,
          '-',
          `£${calculations.totalGrossWage.toFixed(2)}`,
          `£${calculations.totalNi.toFixed(2)}`,
          `£${calculations.totalPension.toFixed(2)}`,
          `£${calculations.totalHolidayAccrual.toFixed(2)}`,
          `${calculations.totalGrossWage > 0 ? (((calculations.totalEmployerCost - calculations.totalGrossWage) / calculations.totalGrossWage) * 100).toFixed(1) : '0.0'}% Avg`,
          `£${calculations.totalEmployerCost.toFixed(2)}`
        ];

        let tx = margin;
        totVals.forEach((val, idx) => {
          pdf.text(val, tx + 2, curY + 4.5);
          tx += pCols[idx].w;
        });
      }

      if (type === 'VARIANCE_REPORT') {
        pdf.addPage();
        let p2Y = margin;

        pdf.setFillColor(76, 29, 149);
        pdf.roundedRect(margin, p2Y, contentWidth, 15, 2, 2, 'F');
        pdf.setTextColor(255, 255, 255);
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(12);
        pdf.text(`${vNameUpper} — ACTUAL vs. PROJECTED VARIANCE  |  ${currentViewWeek.weekId}`, margin + 5, p2Y + 6.5);
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(8);
        pdf.setTextColor(233, 213, 255);
        pdf.text(`Side-by-Side Commercial & Staff Variance Analysis  •  ${weekRangeStr}`, margin + 5, p2Y + 11.8);

        p2Y += 20;

        if (!projectedSummary) {
          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(10);
          pdf.setTextColor(185, 28, 28);
          pdf.text('No Projected Rota data was saved for this week to compare against.', margin, p2Y + 10);
        } else {
          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(9);
          pdf.setTextColor(15, 23, 42);
          pdf.text('1. COMMERCIAL & PAYROLL CATEGORY VARIANCE SUMMARY', margin, p2Y);
          p2Y += 4;

          const vCols = [
            { label: 'METRIC / COST CATEGORY', w: 85 },
            { label: 'PROJECTED', w: 55 },
            { label: 'ACTUAL LOGGED', w: 55 },
            { label: 'VARIANCE (£ / %)', w: contentWidth - 195 }
          ];

          pdf.setFillColor(15, 23, 42);
          pdf.rect(margin, p2Y, contentWidth, 6, 'F');
          pdf.setFontSize(7);
          pdf.setTextColor(255, 255, 255);
          let vx = margin;
          vCols.forEach((c) => {
            pdf.text(c.label, vx + 3, p2Y + 4);
            vx += c.w;
          });
          p2Y += 6;

          const fmtDiff = (diff, isCurrency = true, suffix = '') => {
            const sign = diff > 0 ? '+' : '';
            if (isCurrency) return `${sign}£${diff.toFixed(2)}`;
            return `${sign}${diff.toFixed(1)}${suffix}`;
          };

          const varianceRows = [
            {
              metric: 'Gross Takings (Inc. 20% VAT)',
              proj: `£${projectedSummary.projGrossSales.toFixed(2)}`,
              act: `£${calculations.totalWeeklyGrossSales.toFixed(2)}`,
              diff: fmtDiff(calculations.totalWeeklyGrossSales - projectedSummary.projGrossSales)
            },
            {
              metric: 'Net Sales (Ex. VAT)',
              proj: `£${projectedSummary.projNetSales.toFixed(2)}`,
              act: `£${calculations.totalWeeklyNetSales.toFixed(2)}`,
              diff: fmtDiff(calculations.totalWeeklyNetSales - projectedSummary.projNetSales)
            },
            {
              metric: 'Total Paid Hours',
              proj: `${projectedSummary.totalHours.toFixed(1)}h`,
              act: `${calculations.totalWeeklyHours.toFixed(1)}h`,
              diff: fmtDiff(calculations.totalWeeklyHours - projectedSummary.totalHours, false, 'h')
            },
            {
              metric: 'Base Pay (Gross Basic Wages)',
              proj: `£${projectedSummary.totalGrossWage.toFixed(2)}`,
              act: `£${calculations.totalGrossWage.toFixed(2)}`,
              diff: fmtDiff(calculations.totalGrossWage - projectedSummary.totalGrossWage)
            },
            {
              metric: 'Employer NI Contributions',
              proj: `£${projectedSummary.totalNi.toFixed(2)}`,
              act: `£${calculations.totalNi.toFixed(2)}`,
              diff: fmtDiff(calculations.totalNi - projectedSummary.totalNi)
            },
            {
              metric: 'Employer Pension Contributions',
              proj: `£${projectedSummary.totalPension.toFixed(2)}`,
              act: `£${calculations.totalPension.toFixed(2)}`,
              diff: fmtDiff(calculations.totalPension - projectedSummary.totalPension)
            },
            {
              metric: 'Hourly Holiday Accrual (12.1%)',
              proj: `£${projectedSummary.totalHolidayAccrual.toFixed(2)}`,
              act: `£${calculations.totalHolidayAccrual.toFixed(2)}`,
              diff: fmtDiff(calculations.totalHolidayAccrual - projectedSummary.totalHolidayAccrual)
            },
            {
              metric: 'TOTAL LOADED LABOUR COST',
              proj: `£${projectedSummary.totalEmployerCost.toFixed(2)}`,
              act: `£${calculations.totalEmployerCost.toFixed(2)}`,
              diff: fmtDiff(calculations.totalEmployerCost - projectedSummary.totalEmployerCost),
              highlight: true
            },
            {
              metric: 'Loaded Labour % (of Net Sales)',
              proj: `${projectedSummary.projLabourPct.toFixed(1)}%`,
              act: `${calculations.overallLabourPct.toFixed(1)}%`,
              diff: fmtDiff(calculations.overallLabourPct - projectedSummary.projLabourPct, false, '%'),
              highlight: true
            },
            {
              metric: 'Net Operating Margin Achieved',
              proj: `${projectedSummary.projMarginPct.toFixed(1)}%`,
              act: `${calculations.achievedNetMarginPct.toFixed(1)}%`,
              diff: fmtDiff(calculations.achievedNetMarginPct - projectedSummary.projMarginPct, false, '%')
            }
          ];

          varianceRows.forEach((vr) => {
            pdf.setFillColor(vr.highlight ? 245 : 255, vr.highlight ? 243 : 255, vr.highlight ? 255 : 255);
            pdf.setDrawColor(226, 232, 240);
            pdf.rect(margin, p2Y, contentWidth, 5.8, 'FD');

            pdf.setFont('helvetica', vr.highlight ? 'bold' : 'normal');
            pdf.setFontSize(7.4);
            pdf.setTextColor(15, 23, 42);

            let cx = margin;
            [vr.metric, vr.proj, vr.act, vr.diff].forEach((val, idx) => {
              if (idx === 3) pdf.setFont('helvetica', 'bold');
              pdf.text(val, cx + 3, p2Y + 4);
              cx += vCols[idx].w;
            });
            p2Y += 5.8;
          });

          p2Y += 7;

          const sCols = [
            { label: 'TEAM MEMBER', w: 55 },
            { label: 'PROJ HOURS', w: 32 },
            { label: 'ACTUAL HOURS', w: 34 },
            { label: 'HOURS DIFF', w: 32 },
            { label: 'PROJ TOTAL COST', w: 40 },
            { label: 'ACTUAL TOTAL COST', w: 42 },
            { label: 'COST VARIANCE', w: contentWidth - 235 }
          ];

          const drawStaffVarianceHeader = (yPos, continued = false) => {
            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(9);
            pdf.setTextColor(15, 23, 42);
            pdf.text(
              continued
                ? '2. STAFF-BY-STAFF HOURS & COST VARIANCE (CONTINUED)'
                : '2. STAFF-BY-STAFF HOURS & COST VARIANCE',
              margin,
              yPos
            );
            const nextY = yPos + 3.5;
            pdf.setFillColor(15, 23, 42);
            pdf.rect(margin, nextY, contentWidth, 6, 'F');
            pdf.setFontSize(6.5);
            pdf.setTextColor(255, 255, 255);
            let sx = margin;
            sCols.forEach((c) => {
              pdf.text(c.label, sx + 2.5, nextY + 4);
              sx += c.w;
            });
            return nextY + 6;
          };

          if (p2Y + 18 > bottomLimit) {
            pdf.addPage();
            p2Y = margin + 4;
          }
          p2Y = drawStaffVarianceHeader(p2Y, false);

          const allStaffIds = Array.from(
            new Set([
              ...calculations.staffStats.map((s) => s.id),
              ...Object.keys(projectedSummary.perStaff)
            ])
          );

          allStaffIds.forEach((sid) => {
            if (p2Y + 6 > bottomLimit) {
              pdf.addPage();
              p2Y = drawStaffVarianceHeader(margin + 4, true);
            }

            const actStat = calculations.staffStats.find((s) => s.id === sid);
            const projStat = projectedSummary.perStaff[sid];
            const name = actStat?.name || projStat?.name || sid;

            const pHrs = projStat ? projStat.hours : 0;
            const aHrs = actStat ? actStat.totalHours : 0;
            const hDiff = aHrs - pHrs;

            const pCost = projStat ? projStat.totalCost : 0;
            const aCost = actStat ? actStat.totalCost : 0;
            const cDiff = aCost - pCost;

            pdf.setFillColor(255, 255, 255);
            pdf.setDrawColor(226, 232, 240);
            pdf.rect(margin, p2Y, contentWidth, 5.6, 'FD');

            pdf.setFont('helvetica', 'normal');
            pdf.setFontSize(7.4);
            pdf.setTextColor(30, 41, 59);

            const vals = [
              name,
              `${pHrs.toFixed(1)}h`,
              `${aHrs.toFixed(1)}h`,
              `${hDiff > 0 ? '+' : ''}${hDiff.toFixed(1)}h`,
              `£${pCost.toFixed(2)}`,
              `£${aCost.toFixed(2)}`,
              `${cDiff > 0 ? '+' : ''}£${cDiff.toFixed(2)}`
            ];

            let scx = margin;
            vals.forEach((val, idx) => {
              if (idx === 0 || idx === 6) pdf.setFont('helvetica', 'bold');
              else pdf.setFont('helvetica', 'normal');
              pdf.text(val, scx + 2.5, p2Y + 3.9);
              scx += sCols[idx].w;
            });
            p2Y += 5.6;
          });
        }
      }

      pdf.setFont('helvetica', 'italic');
      pdf.setFontSize(6.5);
      pdf.setTextColor(148, 163, 184);
      pdf.text(
        'Operational management estimate only — verify statutory deductions in payroll software.',
        margin,
        pageHeight - 5
      );

      pdf.save(`${venueId}-${activeMode}-${currentViewWeek.weekId}-${type}.pdf`);
    } catch (err) {
      console.error('PDF export failed:', err);
      alert(`PDF generation failed: ${err.message}`);
    } finally {
      setIsExporting(false);
      setShowDownloadModal(false);
    }
  };

  const triggerReportDownload = (reportType) => {
    if (downloadFormat === 'EXCEL') {
      handleExportExcel(reportType);
    } else {
      handleExportPdf(reportType);
    }
  };

  const resolveOnCostPct = (presetId, customVal) => {
    if (presetId === 'DEFAULT') return null;
    if (presetId === 'CUSTOM') {
      const parsed = parseFloat(customVal);
      return Number.isNaN(parsed) ? null : parsed;
    }
    const found = ON_COST_PRESETS.find((p) => p.id === presetId);
    return found ? found.pct : null;
  };

  const toggleNewStaffQualCategory = (catId) => {
    setNewStaffQualifiedCategories((prev) =>
      prev.includes(catId) ? prev.filter((id) => id !== catId) : [...prev, catId]
    );
  };

  const toggleEditStaffQualCategory = (catId) => {
    setEditStaffQualifiedCategories((prev) =>
      prev.includes(catId) ? prev.filter((id) => id !== catId) : [...prev, catId]
    );
  };

  const handleAddNewStaff = async (e) => {
    e.preventDefault();
    if (!newStaffName.trim() || !supabase) return;

    const cleanPin = newStaffPin.replace(/\D/g, '').slice(0, 4);
    if (cleanPin && cleanPin.length !== 4) {
      alert('4-digit PIN must be exactly 4 numbers.');
      return;
    }

    const id = `${venueId}_` + newStaffName.toLowerCase().replace(/[^a-z0-9]/g, '_') + '_' + Math.floor(Math.random() * 1000);
    const order = venueStaffList.length + 1;
    const onCostPctValue = (newStaffIsCoverOnly || newStaffIsSalaried)
      ? null
      : resolveOnCostPct(newStaffOnCostPreset, newStaffCustomOnCost);

    const payload = {
      id,
      venue_id: venueId,
      name: newStaffName.trim(),
      phone: newStaffPhone.trim() || null,
      email: newStaffEmail.trim() || null,
      access_role: newStaffRole,
      skill_tier: newStaffSkillTier,
      is_cover_only: newStaffIsCoverOnly,
      is_keyholder: newStaffIsKeyholder,
      qualified_categories: newStaffQualifiedCategories,
      is_salaried: newStaffIsCoverOnly ? false : newStaffIsSalaried,
      annual_salary: !newStaffIsCoverOnly && newStaffIsSalaried ? Number(newStaffSalary) : 0,
      contract_hours: !newStaffIsCoverOnly && newStaffIsSalaried ? Number(newStaffContractHours) : 0,
      rate: Number(newStaffRate) || 13.00,
      target_weekly_hours: Number(newStaffTargetHours) || 35,
      on_cost_pct: onCostPctValue,
      availability: DEFAULT_WEEK_AVAILABILITY,
      is_active: true,
      display_order: order
    };

    const { error } = await supabase.from('venue_staff').insert(payload);
    if (!error) {
      const pinToSet = cleanPin || String(Math.floor(1000 + Math.random() * 9000));
      const { error: pinErr } = await supabase.rpc('set_staff_pin_hash', {
        p_venue_id: venueId,
        p_staff_id: id,
        p_pin: pinToSet
      });
      if (pinErr) {
        alert(`Staff added, but PIN was not set: ${pinErr.message}`);
      } else if (!cleanPin) {
        alert(`Assigned PIN ${pinToSet} to ${newStaffName.trim()}.`);
      }

      setNewStaffName('');
      setNewStaffPhone('');
      setNewStaffEmail('');
      setNewStaffPin('');
      setNewStaffRole('user');
      setNewStaffSkillTier('standard');
      setNewStaffIsKeyholder(false);
      setNewStaffQualifiedCategories([]);
      setNewStaffOnCostPreset('DEFAULT');
      setNewStaffCustomOnCost('28.4');
      fetchVenueStaffAndConfig();
    } else {
      alert(error.message);
    }
  };

  const openEditStaffModal = (member) => {
    setEditingStaffMember(member);
    setEditStaffName(member.name);
    setEditStaffPhone(member.phone || '');
    setEditStaffEmail(member.email || '');
    setEditStaffPin('');
    setEditStaffRole(member.access_role || 'user');
    setEditStaffSkillTier(member.skill_tier || 'standard');
    setEditStaffIsKeyholder(Boolean(member.is_keyholder));
    setEditStaffQualifiedCategories(Array.isArray(member.qualified_categories) ? member.qualified_categories : []);
    setEditStaffIsSalaried(Boolean(member.is_salaried));
    setEditStaffSalary(String(member.annual_salary || '34000'));
    setEditStaffContractHours(String(member.contract_hours || '45'));
    setEditStaffRate(String(member.rate || '13.00'));
    setEditStaffTargetHours(String(member.target_weekly_hours || '35'));

    const presetId = getPresetIdFromPct(member.on_cost_pct);
    setEditStaffOnCostPreset(presetId);
    setEditStaffCustomOnCost(
      member.on_cost_pct !== null && member.on_cost_pct !== undefined
        ? String(member.on_cost_pct)
        : String(WORKSPACE_DEFAULT_ON_COST)
    );
  };

  const handleSaveEditStaff = async (e) => {
    e.preventDefault();
    if (!editingStaffMember || !supabase) return;

    const cleanPin = editStaffPin.replace(/\D/g, '').slice(0, 4);
    if (cleanPin && cleanPin.length !== 4) {
      alert('4-digit PIN must be 4 digits.');
      return;
    }

    const isCover = Boolean(editingStaffMember.is_cover_only);
    const onCostPctValue = isCover ? null : resolveOnCostPct(editStaffOnCostPreset, editStaffCustomOnCost);

    const updates = {
      name: editStaffName.trim(),
      phone: editStaffPhone.trim() || null,
      email: editStaffEmail.trim() || null,
      access_role: editStaffRole,
      skill_tier: editStaffSkillTier,
      is_keyholder: editStaffIsKeyholder,
      qualified_categories: editStaffQualifiedCategories,
      is_salaried: isCover ? false : editStaffIsSalaried,
      annual_salary: !isCover && editStaffIsSalaried ? Number(editStaffSalary) : 0,
      contract_hours: !isCover && editStaffIsSalaried ? Number(editStaffContractHours) : 0,
      rate: Number(editStaffRate) || 13.00,
      target_weekly_hours: Number(editStaffTargetHours) || 35,
      on_cost_pct: onCostPctValue
    };

    const { error } = await supabase.from('venue_staff').update(updates).eq('id', editingStaffMember.id);
    if (!error) {
      if (cleanPin) {
        const { error: pinErr } = await supabase.rpc('set_staff_pin_hash', {
          p_venue_id: venueId,
          p_staff_id: editingStaffMember.id,
          p_pin: cleanPin
        });
        if (pinErr) {
          alert(pinErr.message);
          return;
        }
      }
      setEditingStaffMember(null);
      fetchVenueStaffAndConfig();
    } else {
      alert(error.message);
    }
  };

  const handlePermanentDeleteStaff = async (staffId, staffName) => {
    if (!window.confirm(`Permanently remove ${staffName} and clear their holiday records?`)) return;
    if (!supabase) return;

    await supabase.from('holiday_requests').delete().eq('staff_id', staffId);
    await supabase.from('venue_staff').delete().eq('id', staffId);

    setStaff(prev => prev.filter(s => s.id !== staffId));
    setVenueStaffList(prev => prev.filter(s => s.id !== staffId));
    setHolidayRequests(prev => prev.filter(r => r.staff_id !== staffId));
  };

  const handleUpdateStaffDayAvailability = (staffId, dayKey, patch) => {
    setVenueStaffList((prev) =>
      prev.map((s) => {
        if (s.id !== staffId) return s;
        const curDay = normalizeDayAvailability(s.availability?.[dayKey]);
        const nextAvail = {
          ...normalizeWeekAvailability(s.availability),
          [dayKey]: { ...curDay, ...patch }
        };
        return { ...s, availability: nextAvail };
      })
    );
    setAvailabilityDirty(true);
  };

  const handleSaveAllAvailabilityToDb = async () => {
    if (!supabase) return;
    for (const member of venueStaffList.filter((s) => !s.is_cover_only)) {
      const { error } = await supabase
        .from('venue_staff')
        .update({ availability: normalizeWeekAvailability(member.availability) })
        .eq('id', member.id);
      if (error) {
        alert(`Could not save availability for ${member.name}: ${error.message}`);
        return;
      }
    }
    await fetchVenueStaffAndConfig();
    setAvailabilityDirty(false);
    alert('Staff availability saved to venue.');
  };

  const handleTogglePaidBreaks = async () => {
    const updated = { ...breakRules, paid: !breakRules.paid };
    setBreakRules(updated);
    const res = await saveVenueSettingsToDb({ break_rules: updated });
    if (!res.ok) alert(`Could not save break policy: ${res.error}`);
  };

  const handleAddBreakTier = async (e) => {
    e.preventDefault();
    const minH = parseFloat(newBreakMinHours);
    const mins = parseInt(newBreakMinutes, 10);
    if (Number.isNaN(minH) || Number.isNaN(mins) || mins <= 0) return;

    const updatedTiers = [...(breakRules.tiers || []), { minHours: minH, breakMinutes: mins }]
      .sort((a, b) => Number(a.minHours) - Number(b.minHours));
    const updated = { ...breakRules, tiers: updatedTiers };

    setBreakRules(updated);
    const res = await saveVenueSettingsToDb({ break_rules: updated });
    if (!res.ok) alert(`Could not save break tier: ${res.error}`);
  };

  const handleRemoveBreakTier = async (idx) => {
    const updatedTiers = (breakRules.tiers || []).filter((_, i) => i !== idx);
    const updated = { ...breakRules, tiers: updatedTiers };
    setBreakRules(updated);
    const res = await saveVenueSettingsToDb({ break_rules: updated });
    if (!res.ok) alert(`Could not update break rules: ${res.error}`);
  };

  const handleBenchmarkHourChange = (dayKey, val) => {
    const num = val === '' ? 0 : Number(val);
    setBenchmarks(prev => ({
      ...prev,
      hours: { ...prev.hours, [dayKey]: num }
    }));
  };

  const handleBenchmarkStaffChange = (dayKey, val) => {
    const num = val === '' ? 0 : Number(val);
    setBenchmarks(prev => ({
      ...prev,
      staffCount: { ...prev.staffCount, [dayKey]: num }
    }));
  };

  const handleSaveBenchmarksToDb = async () => {
    const res = await saveVenueSettingsToDb({
      standard_daily_hours: benchmarks.hours,
      standard_staff_count: benchmarks.staffCount,
      target_labour_pct: Number(targetLabourPct) || 30.0,
      payroll_rates: payrollRates
    });
    if (!res.ok) {
      alert(`Could not save targets & rates: ${res.error}`);
      return;
    }
    await fetchVenueStaffAndConfig();
    alert('Targets, labour % ceiling & UK payroll rates saved to venue.');
  };

  const handleUpdateOpeningHours = (dayKey, field, val) => {
    setShiftRules((prev) => ({
      ...prev,
      openingHours: {
        ...(prev.openingHours || DEFAULT_SHIFT_RULES.openingHours),
        [dayKey]: {
          ...(prev.openingHours?.[dayKey] || { open: '10:00', close: '00:00' }),
          [field]: val
        }
      }
    }));
  };

  const handleSaveShiftRulesToDb = async (e) => {
    e.preventDefault();
    const res = await saveVenueSettingsToDb({ shift_rules: shiftRules });
    if (!res.ok) {
      alert(`Could not save shift rules: ${res.error}`);
      return;
    }
    await fetchVenueStaffAndConfig();
    alert('Venue shift rules & opening hours saved.');
  };

  const handleSaveHolidayRulesToDb = async (e) => {
    e.preventDefault();
    const res = await saveVenueSettingsToDb({ holiday_rules: holidayRules });
    if (!res.ok) {
      alert(`Could not save holiday rules: ${res.error}`);
      return;
    }
    await fetchVenueStaffAndConfig();
    alert('Holiday rules saved to venue.');
  };

  const handleAddCategory = (e) => {
    e.preventDefault();
    if (!newCatLabel.trim()) return;

    const id = newCatLabel.toUpperCase().replace(/[^A-Z0-9]/g, '_') + '_' + Math.floor(10 + Math.random() * 89);
    const newCat = {
      id,
      label: newCatLabel.trim(),
      color: newCatColor,
      bg: `${newCatColor}15`,
      text: newCatColor
    };

    setCategories((prev) => [...prev, newCat]);
    setCategoriesDirty(true);
    setNewCatLabel('');
  };

  const handleStartEditCategory = (cat) => {
    setEditingCategoryId(cat.id);
    setEditCategoryLabel(cat.label);
    setEditCategoryColor(cat.color);
  };

  const handleSaveEditCategory = (catId) => {
    if (!editCategoryLabel.trim()) return;

    setCategories((prev) =>
      prev.map((c) =>
        c.id === catId
          ? {
              ...c,
              label: editCategoryLabel.trim(),
              color: editCategoryColor,
              bg: `${editCategoryColor}15`,
              text: editCategoryColor
            }
          : c
      )
    );
    setCategoriesDirty(true);
    setEditingCategoryId(null);
  };

  const handleRemoveCategory = (catId) => {
    setCategories((prev) => prev.filter((c) => c.id !== catId));
    setCategoriesDirty(true);
  };

  const handleSaveCategoriesToDb = async () => {
    const res = await saveVenueSettingsToDb({ shift_categories: categories });
    if (!res.ok) {
      alert(`Could not save categories: ${res.error}`);
      return;
    }
    await fetchVenueStaffAndConfig();
    setCategoriesDirty(false);
    alert('Categories saved to venue.');
  };

  const handleToggleShiftDisplayMode = (nextMode) => {
    setShiftDisplayMode(nextMode);
    setPresetsDirty(true);
  };

  const handleAddPreset = (e) => {
    e.preventDefault();
    if (!newPresetLabel.trim()) return;

    const newObj = {
      label: newPresetLabel.trim(),
      start: newPresetStart,
      end: newPresetEnd,
      categoryId: newPresetCategory || 'DEFAULT'
    };

    setPresetsByDay((prev) => ({
      ...prev,
      [presetDayTarget]: [...(prev[presetDayTarget] || []), newObj]
    }));
    setPresetsDirty(true);
    setNewPresetLabel('');
  };

  const handleRemovePreset = (dayKey, index) => {
    setPresetsByDay((prev) => ({
      ...prev,
      [dayKey]: (prev[dayKey] || []).filter((_, i) => i !== index)
    }));
    setPresetsDirty(true);
  };

  const handleSavePresetsToDb = async () => {
    const res = await saveVenueSettingsToDb({
      presets_by_day: presetsByDay,
      shift_display_mode: shiftDisplayMode
    });
    if (!res.ok) {
      alert(`Could not save presets: ${res.error}`);
      return;
    }
    await fetchVenueStaffAndConfig();
    setPresetsDirty(false);
    alert('Presets saved to venue.');
  };

  const addLockedDate = async (e) => {
    e.preventDefault();
    if (!newLockDate || !supabase) return;
    await supabase.from('locked_dates').upsert({
      date: newLockDate,
      venue_id: venueId,
      reason: newLockReason
    });
    setNewLockDate('');
    fetchHolidaysAndLocks();
  };

  const removeLockedDate = async (dateStr) => {
    if (!supabase) return;
    await supabase.from('locked_dates').delete().eq('date', dateStr).eq('venue_id', venueId);
    fetchHolidaysAndLocks();
  };

  const updateHolidayStatus = async (id, newStatus) => {
    if (!supabase) return;
    const target = holidayRequests.find(r => r.id === id);
    await supabase.from('holiday_requests').update({
      status: newStatus,
      reviewed_at: new Date().toISOString(),
      reviewed_by: 'Admin (Rota Console)'
    }).eq('id', id);

    if (target) {
      await supabase.from('holiday_activity_log').insert({
        venue_id: venueId,
        staff_id: target.staff_id,
        staff_name: target.staff_name,
        action: newStatus.toUpperCase(),
        details: `Admin marked holiday ${newStatus} for ${formatRange(target.start_date, target.end_date)}`,
        target_date: target.start_date
      });
    }
    fetchHolidaysAndLocks();
  };

  const sortedAndFilteredRequests = useMemo(() => {
    let list = [...holidayRequests];
    if (gmFilter !== 'ALL') list = list.filter(r => r.status.toUpperCase() === gmFilter);
    if (gmSortBy === 'SUBMISSION') {
      return list.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    } else {
      return list.sort((a, b) => new Date(a.start_date) - new Date(b.start_date));
    }
  }, [holidayRequests, gmFilter, gmSortBy]);

  const coverPoolStaff = useMemo(() => {
    return venueStaffList.filter(s => s.is_cover_only && s.is_active !== false);
  }, [venueStaffList]);

  if (authChecking) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4 text-xs font-bold text-slate-400">
        Verifying workspace session...
      </div>
    );
  }

  if (!activeVenue) {
    return <AuthPortal onAuthenticated={(venue) => setActiveVenue(venue)} />;
  }

  const activeMobileDayObj =
    currentViewWeek.daysArray.find((d) => d.key === mobileSelectedDay) || currentViewWeek.daysArray[0];

  const pendingHolidayCount = holidayRequests.filter(r => r.status === 'pending').length;

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-800 p-1.5 sm:p-4 select-none font-sans text-xs sm:text-sm">
      {/* TOP TOOLBAR: z-40 */}
      <div className="max-w-[1400px] mx-auto sticky top-1 sm:top-2 z-40 bg-white/95 backdrop-blur rounded-xl shadow-sm border border-slate-200/80 p-2 sm:p-2.5 mb-2 sm:mb-2.5 relative">
        
        {/* --- MOBILE COMPACT HEADER (< 768px ONLY) --- */}
        <div className="flex md:hidden flex-col gap-1">
          <div className="flex items-center justify-between gap-1">
            <div className="flex items-center gap-1 min-w-0">
              <span className="font-black text-slate-900 text-[11px] truncate max-w-[72px]">
                {activeVenue.venue_name}
              </span>

              <div className="flex items-center bg-slate-100 p-0.5 rounded text-[9px] font-extrabold shrink-0">
                <button
                  onClick={() => handleSwitchMode('PROJECTED')}
                  className={`px-1.5 py-0.5 rounded transition ${
                    activeMode === 'PROJECTED' ? 'bg-purple-600 text-white' : 'text-slate-500'
                  }`}
                >
                  PROJ
                </button>
                <button
                  onClick={() => handleSwitchMode('ACTUAL')}
                  className={`px-1.5 py-0.5 rounded transition ${
                    activeMode === 'ACTUAL' ? 'bg-emerald-600 text-white' : 'text-slate-500'
                  }`}
                >
                  ACT
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  setPickerMonthDate(activeDate);
                  setShowWeekCalendar(!showWeekCalendar);
                }}
                className="bg-slate-100 px-1.5 py-0.5 rounded text-[10px] font-extrabold text-slate-700 flex items-center gap-0.5 shrink-0"
              >
                <CalendarIcon className="w-2.5 h-2.5 text-purple-600" />
                <span>{currentViewWeek.weekId.replace(/^\d{4}-/, '')}</span>
              </button>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                onClick={() => setShowAvailabilityOverlay(!showAvailabilityOverlay)}
                className={`p-1 rounded-md border transition ${
                  showAvailabilityOverlay
                    ? 'bg-rose-50 border-rose-200 text-rose-700'
                    : 'bg-white border-slate-200 text-slate-500'
                }`}
                title="Availability"
              >
                <Clock className="w-3 h-3" />
              </button>

              <button
                onClick={() => setShowGmPortal(true)}
                className="px-1.5 py-1 rounded-md font-bold text-[10px] bg-purple-50 text-purple-900 border border-purple-200 flex items-center gap-0.5"
              >
                <span>Holiday</span>
                {pendingHolidayCount > 0 && (
                  <span className="w-3.5 h-3.5 rounded-full bg-purple-600 text-white text-[8px] flex items-center justify-center font-black">
                    {pendingHolidayCount}
                  </span>
                )}
              </button>

              <button
                onClick={() => setShowDateLocker(true)}
                className="p-1 rounded-md bg-slate-50 text-slate-700 border border-slate-200"
                title="Lock Dates"
              >
                <CalendarX2 className="w-3 h-3" />
              </button>

              <button
                onClick={() => setShowAiHelper(true)}
                className="p-1 rounded-md bg-purple-600 text-white"
                title="Rota Helper"
              >
                <Sparkles className="w-3 h-3" />
              </button>

              <button
                onClick={() => setShowSettings(true)}
                className="p-1 rounded-md bg-slate-900 text-white"
                title="Settings"
              >
                <Sliders className="w-3 h-3" />
              </button>

              <button
                onClick={() => setShowDownloadModal(true)}
                className="p-1 rounded-md bg-white text-slate-700 border border-slate-200"
                title="Download"
              >
                <Download className="w-3 h-3" />
              </button>

              <button
                onClick={handleVenueLogout}
                className="p-1 rounded-md border border-slate-200 text-slate-500"
                title="Sign out"
              >
                <LogOut className="w-3 h-3" />
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between text-[10px] text-slate-500 font-semibold pt-1 border-t border-slate-100">
            <div className="flex items-center gap-1.5 truncate">
              <span>Net: <strong className="text-slate-900">£{calculations.totalWeeklyNetSales.toFixed(0)}</strong></span>
              <span>•</span>
              <span>
                Lab: <strong className={calculations.overallLabourPct <= calculations.targetPct ? 'text-emerald-700' : 'text-rose-700'}>
                  {calculations.overallLabourPct.toFixed(1)}%
                </strong>
              </span>
            </div>

            <div className="flex items-center gap-0.5 bg-slate-100 p-0.5 rounded text-[9px] font-extrabold shrink-0">
              <button
                type="button"
                onClick={() => setMobileViewMode('MINIMAL')}
                className={`px-1.5 py-0.5 rounded transition flex items-center gap-0.5 ${
                  mobileViewMode === 'MINIMAL' ? 'bg-slate-900 text-white' : 'text-slate-600'
                }`}
              >
                <Smartphone className="w-2.5 h-2.5" />
                <span>Day</span>
              </button>
              <button
                type="button"
                onClick={() => setMobileViewMode('WEEK')}
                className={`px-1.5 py-0.5 rounded transition flex items-center gap-0.5 ${
                  mobileViewMode === 'WEEK' ? 'bg-slate-900 text-white' : 'text-slate-600'
                }`}
              >
                <Columns3 className="w-2.5 h-2.5" />
                <span>Week</span>
              </button>
            </div>
          </div>
        </div>

        {/* --- DESKTOP HEADER --- */}
        <div className="hidden md:flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2 font-bold text-slate-900 text-sm">
                <span>{activeVenue.venue_name}</span>

                <div className="flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-lg text-[10px] font-extrabold">
                  <button
                    onClick={() => handleSwitchMode('PROJECTED')}
                    className={`px-2 py-0.5 rounded-md transition ${
                      activeMode === 'PROJECTED'
                        ? 'bg-purple-600 text-white shadow-2xs'
                        : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    PROJECTED
                  </button>
                  <button
                    onClick={() => handleSwitchMode('ACTUAL')}
                    className={`px-2 py-0.5 rounded-md transition ${
                      activeMode === 'ACTUAL'
                        ? 'bg-emerald-600 text-white shadow-2xs'
                        : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    ACTUAL
                  </button>
                </div>

                <div className="flex items-center gap-1 bg-slate-100 px-2 py-0.5 rounded-lg text-xs font-bold text-slate-700">
                  <button onClick={() => navigateWeek(-1)} className="hover:text-slate-900" title="Previous week">
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPickerMonthDate(activeDate);
                      setShowWeekCalendar(!showWeekCalendar);
                    }}
                    className="hover:text-purple-700 flex items-center gap-1 px-0.5"
                    title="Open calendar to jump to a week"
                  >
                    <CalendarIcon className="w-3 h-3 text-purple-600" />
                    <span>{currentViewWeek.weekId}</span>
                  </button>
                  <button onClick={() => navigateWeek(1)} className="hover:text-slate-900" title="Next week">
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                {isPublished && (
                  <span className="flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                    <Lock className="w-3 h-3 text-emerald-600" /> Published
                  </span>
                )}

                {syncStatus === 'synced' && (
                  <span className="flex items-center gap-1 text-[10px] font-medium text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200/60">
                    <CloudCheck className="w-3 h-3" /> Saved
                  </span>
                )}
              </div>

              <div className="text-[11px] text-slate-500 font-medium flex flex-wrap items-center gap-x-2">
                <span>Gross: <strong className="text-slate-900">£{calculations.totalWeeklyGrossSales.toFixed(2)}</strong></span>
                <span>•</span>
                <span>Net: <strong className="text-slate-900">£{calculations.totalWeeklyNetSales.toFixed(2)}</strong></span>
                <span>•</span>
                <span>Base Pay: <strong className="text-slate-700">£{calculations.totalGrossWage.toFixed(2)} ({calculations.rawWagePct.toFixed(1)}%)</strong></span>
                <span>•</span>
                <span>Loaded Labour: <strong className="text-slate-900">£{calculations.totalEmployerCost.toFixed(2)} ({calculations.overallLabourPct.toFixed(1)}% / {calculations.targetPct}% tgt)</strong></span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={() => setShowAvailabilityOverlay(!showAvailabilityOverlay)}
              className={`px-2 py-1.5 rounded-lg font-bold text-xs transition flex items-center gap-1 border ${
                showAvailabilityOverlay 
                  ? 'bg-rose-50 border-rose-200 text-rose-800' 
                  : 'bg-white border-slate-200 text-slate-600'
              }`}
              title="Toggle Availability Overlay"
            >
              {showAvailabilityOverlay ? <Eye className="w-3.5 h-3.5 text-rose-600" /> : <EyeOff className="w-3.5 h-3.5 text-slate-400" />}
              <span>Availability</span>
            </button>

            <button
              onClick={() => setShowAiHelper(true)}
              className="px-2.5 py-1.5 rounded-lg font-bold text-xs bg-purple-600 text-white hover:bg-purple-700 transition flex items-center gap-1.5 shadow-2xs"
              title="Open AI Rota Helper"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Rota AI</span>
            </button>

            <button
              onClick={() => setShowSettings(true)}
              className="px-2.5 py-1.5 rounded-lg font-bold text-xs bg-slate-900 text-white hover:bg-slate-800 transition flex items-center gap-1.5 shadow-2xs"
              title="Open Preferences Sidebar"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Settings</span>
            </button>

            <button
              onClick={() => setShowGmPortal(true)}
              className="px-2.5 py-1.5 rounded-lg font-bold text-xs bg-purple-50 text-purple-900 border border-purple-200 hover:bg-purple-100 transition flex items-center gap-1.5 shadow-2xs"
              title="Open Holiday Approval Desk"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-purple-600" />
              <span>Holiday Desk</span>
              {pendingHolidayCount > 0 && (
                <span className="w-4 h-4 rounded-full bg-purple-600 text-white text-[9px] flex items-center justify-center font-black">
                  {pendingHolidayCount}
                </span>
              )}
            </button>

            <button
              onClick={() => setShowDateLocker(true)}
              className="px-2.5 py-1.5 rounded-lg font-bold text-xs bg-slate-50 text-slate-700 border border-slate-200 hover:bg-slate-100 transition flex items-center gap-1.5"
              title="Lock Custom Dates from Holidays"
            >
              <CalendarX2 className="w-3.5 h-3.5 text-slate-600" />
              <span>Lock Dates</span>
            </button>

            {!isPublished && (
              <button
                onClick={clearEntireWeek}
                className="p-1.5 rounded-lg border border-slate-200 text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition"
                title="Clear all shifts"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}

            <button
              onClick={togglePublishedStatus}
              className={`px-2.5 py-1.5 rounded-lg font-bold text-xs transition flex items-center gap-1 border ${
                isPublished 
                  ? 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700' 
                  : 'bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100'
              }`}
            >
              {isPublished ? (
                <>
                  <Unlock className="w-3.5 h-3.5" />
                  <span>Reopen Draft</span>
                </>
              ) : (
                <>
                  <Lock className="w-3.5 h-3.5 text-amber-700" />
                  <span>Publish & Lock</span>
                </>
              )}
            </button>

            <button
              onClick={() => setShowDownloadModal(true)}
              className="px-2.5 py-1.5 rounded-lg font-semibold text-xs bg-white text-slate-700 border border-slate-200 hover:bg-slate-50 transition flex items-center gap-1 shadow-sm active:scale-95"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download</span>
            </button>

            <button
              onClick={handleVenueLogout}
              className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-rose-600 hover:bg-rose-50 transition"
              title="Sign out"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Shared Week Calendar Popover */}
        {showWeekCalendar && (
          <div className="absolute left-2 top-14 w-72 bg-white rounded-2xl shadow-2xl border border-slate-200 p-3.5 z-50 text-xs">
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100">
              <span className="font-extrabold text-slate-900">
                {MONTH_NAMES[pickerMonthDate.getMonth()]} {pickerMonthDate.getFullYear()}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setPickerMonthDate(new Date(pickerMonthDate.getFullYear(), pickerMonthDate.getMonth() - 1, 1))}
                  className="p-1 rounded-lg hover:bg-slate-100 text-slate-600"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setPickerMonthDate(new Date(pickerMonthDate.getFullYear(), pickerMonthDate.getMonth() + 1, 1))}
                  className="p-1 rounded-lg hover:bg-slate-100 text-slate-600"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowWeekCalendar(false)}
                  className="p-1 rounded-lg hover:bg-slate-100 text-slate-400"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold text-slate-400 mb-1">
              {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
                <div key={i}>{d}</div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1 text-center">
              {weekPickerDays.map((cell, idx) => {
                if (!cell.isCurrentMonth) {
                  return <div key={idx} className="h-7" />;
                }
                const isSameWeek = cell.weekId === currentViewWeek.weekId;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      setActiveDate(cell.dateObj);
                      setShowWeekCalendar(false);
                    }}
                    title={`Jump to ${cell.weekId}`}
                    className={`h-7 rounded-lg text-[11px] font-bold transition ${
                      isSameWeek
                        ? 'bg-purple-600 text-white shadow-2xs'
                        : 'hover:bg-purple-50 text-slate-700'
                    }`}
                  >
                    {cell.dayNumber}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {!hasAnyAdmin && (
        <div className="max-w-[1400px] mx-auto mb-2.5 p-2.5 bg-purple-50 border border-purple-200 rounded-xl flex items-center justify-between gap-2 text-xs">
          <div className="text-purple-950 font-semibold">
            <strong>Add yourself to the team</strong> with a 4-digit PIN to clock hours & request leave quickly while keeping full master access.
          </div>
          <button
            type="button"
            onClick={handleQuickAddSelfAsAdmin}
            className="px-3 py-1.5 bg-purple-600 hover:bg-purple-700 text-white font-bold rounded-lg text-[11px] shrink-0 transition"
          >
            Add Me (Admin PIN)
          </button>
        </div>
      )}

      {/* --- IPHONE PORTRAIT MINIMAL VIEW (< 768px ONLY — RED OVERLAY ONLY) --- */}
      {mobileViewMode === 'MINIMAL' && (
        <div className="md:hidden max-w-[1400px] mx-auto space-y-2 mb-3">
          <div className="bg-white rounded-2xl border border-slate-200/80 p-2 shadow-xs space-y-2">
            <div className="grid grid-cols-7 gap-0.5">
              {currentViewWeek.daysArray.map((d) => {
                const selected = d.key === activeMobileDayObj.key;
                const dayHrs = calculations.dailyMetrics[d.key]?.hours || 0;
                return (
                  <button
                    key={d.key}
                    type="button"
                    onClick={() => setMobileSelectedDay(d.key)}
                    className={`py-1 rounded-lg border text-center transition ${
                      selected
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-700 border-slate-200/70'
                    }`}
                  >
                    <div className="text-[8px] font-black uppercase">{d.label}</div>
                    <div className="text-[11px] font-extrabold leading-tight">{d.date}</div>
                    <div className={`text-[8px] font-semibold ${selected ? 'text-purple-200' : 'text-slate-400'}`}>
                      {dayHrs}h
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between bg-slate-50 border border-slate-200/80 rounded-xl px-2.5 py-1.5">
              <div>
                <div className="text-[9px] font-bold uppercase text-slate-400">
                  {activeMobileDayObj.label} {activeMobileDayObj.date} {activeMobileDayObj.month} Takings
                </div>
                <div className="text-[10px] font-semibold text-slate-600">
                  Paid Hours: <strong className="text-slate-900">{calculations.dailyMetrics[activeMobileDayObj.key]?.hours || 0}h</strong>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <span className="text-[11px] font-bold text-slate-500">£</span>
                <input
                  type="number"
                  step="50"
                  disabled={isPublished}
                  value={grossSales[activeMobileDayObj.key] || ''}
                  placeholder="0"
                  onChange={(e) => updateDailySales(activeMobileDayObj.key, e.target.value)}
                  className="w-20 text-right border border-slate-200 rounded-lg px-2 py-0.5 font-extrabold bg-white text-slate-900"
                />
              </div>
            </div>

            {staff.length === 0 ? (
              <button
                type="button"
                onClick={() => {
                  setSettingsTab('STAFF');
                  setShowSettings(true);
                }}
                className="w-full py-2.5 rounded-xl border-2 border-dashed border-purple-300 bg-purple-50/40 text-purple-900 font-extrabold text-xs"
              >
                + Add Team
              </button>
            ) : (
              <div className="divide-y divide-slate-100">
                {staff.map((member) => {
                  const stat = calculations.staffStats.find((s) => s.id === member.id);
                  const shift = member.shifts[activeMobileDayObj.key];
                  const isOff = !shift || shift.isOff;
                  const catConfig = getCategoryConfig(shift?.categoryId);
                  const dayAvail = normalizeDayAvailability(member.availability?.[activeMobileDayObj.key]);
                  const overlayVis = getAvailabilityOverlayVisual(dayAvail);

                  return (
                    <div
                      key={member.id}
                      onClick={() => {
                        if (isPublished) return;
                        setActiveCell({ staffId: member.id, dayKey: activeMobileDayObj.key });
                        if (shift && !isNonWorkedMarker(shift)) {
                          setCustomStart(shift.start || '16:00');
                          setCustomEnd(shift.end || '01:00');
                          setCustomCategory(shift.categoryId || 'DEFAULT');
                        } else {
                          setCustomCategory('DEFAULT');
                        }
                      }}
                      className={`py-2 px-1 relative flex items-center justify-between gap-2 ${
                        isPublished ? 'cursor-default' : 'cursor-pointer active:bg-slate-50'
                      }`}
                    >
                      {showAvailabilityOverlay && overlayVis.overlay === 'FULL_OFF' && (
                        <div className="absolute inset-0 bg-rose-500/15 border border-rose-300/70 rounded-lg pointer-events-none" />
                      )}
                      {showAvailabilityOverlay && overlayVis.overlay === 'AM_UNAVAILABLE' && (
                        <div className="absolute inset-y-0 left-0 w-1/2 bg-rose-500/15 border-r border-dashed border-rose-300 rounded-l-lg pointer-events-none" />
                      )}
                      {showAvailabilityOverlay && overlayVis.overlay === 'PM_UNAVAILABLE' && (
                        <div className="absolute inset-y-0 right-0 w-1/2 bg-rose-500/15 border-l border-dashed border-rose-300 rounded-r-lg pointer-events-none" />
                      )}

                      <div className="min-w-0 relative z-10">
                        <div className="flex items-center gap-1">
                          <span className="font-extrabold text-slate-900 text-[11px] truncate">{member.name}</span>
                          {member.isKeyholder && <KeyRound className="w-2.5 h-2.5 text-amber-600 shrink-0" />}
                          {stat?.isOverStandard && (
                            <span className="text-[8px] font-black text-amber-700 bg-amber-50 border border-amber-200 px-1 rounded">
                              +{stat.hoursDiff}h
                            </span>
                          )}
                          {stat?.isNlwBreach && (
                            <span className="text-[8px] font-black text-rose-700 bg-rose-50 border border-rose-200 px-1 rounded">
                              NMW
                            </span>
                          )}
                        </div>
                        <div className="text-[9px] text-slate-400 font-semibold">
                          Week: <strong className="text-slate-700">{stat?.totalHours || 0}h</strong>
                        </div>
                      </div>

                      <div className="relative z-10">
                        {shift?.isPaidHoliday ? (
                          <span className="px-2 py-0.5 rounded-md bg-sky-50 border border-sky-200 text-sky-900 font-bold text-[10px]">
                            Paid Hol
                          </span>
                        ) : shift?.isUnpaidLeave ? (
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-slate-700 font-bold text-[10px]">
                            Unpaid Leave
                          </span>
                        ) : shift?.isSsp ? (
                          <span className="px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200 text-rose-800 font-bold text-[10px]">
                            SSP 🤒
                          </span>
                        ) : isOff ? (
                          <span className="px-2 py-0.5 rounded-md border border-dashed border-slate-200 text-slate-400 text-[10px] font-semibold">
                            OFF
                          </span>
                        ) : (
                          <div
                            style={{
                              backgroundColor: catConfig.bg,
                              borderLeftColor: catConfig.color,
                              color: catConfig.text
                            }}
                            className="px-2 py-0.5 rounded-md border border-slate-200/60 border-l-[3px] font-bold text-[10px] shrink-0"
                          >
                            {getShiftCardDisplayText(shift)}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* --- FULL WEEK ROTA TABLE --- */}
      <div className={`space-y-3 ${mobileViewMode === 'MINIMAL' ? 'hidden md:block' : 'block'}`}>
        <div 
          className={`max-w-[1400px] mx-auto bg-white rounded-xl shadow-sm border border-slate-200/80 ${
            isPublished ? 'ring-2 ring-emerald-500/20' : ''
          }`}
        >
          <div className="overflow-x-auto md:overflow-x-clip">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-200/80 bg-slate-50">
                  <th className="p-2 sm:p-2.5 w-28 sm:w-36 min-w-[96px] sm:min-w-[120px] text-[10px] sm:text-[11px] font-semibold text-slate-500 uppercase tracking-wider sticky left-0 bg-slate-50 z-20 border-r border-slate-200/80 rounded-tl-xl">
                    Staff
                  </th>
                  {currentViewWeek.daysArray.map(day => {
                    const isDayLocked = lockedDates.some(l => l.date === day.isoDate);
                    const isSunday = day.key === 'sun';
                    return (
                      <th key={day.key} className={`p-1.5 sm:p-2.5 min-w-[90px] sm:min-w-[125px] border-l border-slate-200/60 ${isSunday ? 'rounded-tr-xl' : ''}`}>
                        <div className="flex flex-col">
                          <div className="flex items-center justify-between gap-1">
                            <div className="flex items-center gap-1">
                              <span className="text-[9px] sm:text-[10px] font-bold text-slate-400 tracking-wider">{day.label}</span>
                              {isDayLocked && (
                                <span className="text-[8px] font-black text-rose-600 bg-rose-50 px-1 rounded flex items-center gap-0.5">
                                  <Lock className="w-2 h-2" />
                                </span>
                              )}
                            </div>

                            {isSunday && (
                              <button
                                type="button"
                                onClick={() => setCompactView(!compactView)}
                                className={`p-1 rounded-md border text-[10px] font-bold transition flex items-center ${
                                  compactView
                                    ? 'bg-purple-600 text-white border-purple-600 shadow-2xs'
                                    : 'bg-white text-slate-500 border-slate-200 hover:text-slate-900 hover:bg-slate-100'
                                }`}
                                title={compactView ? 'Full Rota View' : 'Compact Shortened View'}
                              >
                                {compactView ? <Rows3 className="w-3 h-3" /> : <Rows4 className="w-3 h-3" />}
                              </button>
                            )}
                          </div>
                          <span className="text-sm sm:text-base font-extrabold text-slate-900 leading-tight">
                            {day.date} <span className="text-[9px] sm:text-[10px] font-normal text-slate-400">{day.month}</span>
                          </span>
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {staff.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSettingsTab('STAFF');
                          setShowSettings(true);
                        }}
                        className="w-full h-12 rounded-lg border-2 border-dashed border-purple-300 bg-purple-50/40 hover:bg-purple-100/70 text-purple-900 font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 transition"
                      >
                        <UserPlus className="w-4 h-4 text-purple-600" />
                        <span>+ Add Team</span>
                      </button>
                    </td>
                  </tr>
                ) : (
                  staff.map(member => {
                    const stat = calculations.staffStats.find(s => s.id === member.id);
                    return (
                      <tr key={member.id} className="hover:bg-slate-50/40 transition">
                        <td className={`${compactView ? 'px-2 py-1' : 'p-1.5 sm:p-2.5'} sticky left-0 bg-white z-10 border-r border-slate-200/80 shadow-[2px_0_6px_rgba(15,23,42,0.03)]`}>
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-bold text-slate-900 text-[11px] sm:text-sm tracking-tight truncate flex items-center gap-1">
                              <span>{member.name}</span>
                              {member.isKeyholder && <KeyRound className="w-2.5 h-2.5 text-amber-600 shrink-0" title="Keyholder / Supervisor" />}
                            </span>
                            {stat?.isOverStandard && (
                              <span 
                                className="text-[8px] sm:text-[9px] font-black text-amber-700 bg-amber-50 border border-amber-200 px-1 rounded shrink-0"
                                title={`Scheduled ${stat.totalHours}h (Target: ${stat.targetHours}h)`}
                              >
                                +{stat.hoursDiff}h
                              </span>
                            )}
                          </div>
                          {compactView ? (
                            <div className="text-[9px] sm:text-[10px] font-bold text-slate-600 leading-tight">
                              {stat?.totalHours}h
                            </div>
                          ) : (
                            <div className="text-[9px] sm:text-[10px] font-medium text-slate-400 mt-0.5 flex flex-wrap items-center gap-1">
                              <span className="hidden sm:inline">{stat?.shiftsCount} sh • </span>
                              <strong className="text-slate-700">{stat?.totalHours}h</strong>
                              {member.skillTier === 'senior' && (
                                <span className="hidden sm:inline text-[8px] font-black text-purple-700 bg-purple-50 px-1 rounded">
                                  SR
                                </span>
                              )}
                              {member.skillTier === 'trainee' && (
                                <span className="hidden sm:inline text-[8px] font-black text-amber-700 bg-amber-50 px-1 rounded">
                                  TR
                                </span>
                              )}
                              {member.isSalaried && (
                                <span className="hidden sm:inline text-[8px] font-black text-purple-700 bg-purple-50 px-1 rounded">
                                  Sal
                                </span>
                              )}
                              {member.isCoverOnly && (
                                <span className="hidden sm:inline text-[8px] font-black text-sky-700 bg-sky-50 px-1 rounded">
                                  Cov
                                </span>
                              )}
                              {stat?.isNlwBreach && (
                                <span
                                  className="text-[8px] font-black text-rose-700 bg-rose-50 border border-rose-200 px-1 rounded flex items-center gap-0.5"
                                  title={`Implied rate £${stat.impliedActualHourlyRate.toFixed(2)}/hr is below UK NLW (£${payrollRates.nlwRate}/hr)`}
                                >
                                  <AlertTriangle className="w-2.5 h-2.5" /> NLW
                                </span>
                              )}
                            </div>
                          )}
                        </td>

                        {currentViewWeek.daysArray.map(day => {
                          const holiday = getStaffHolidayDetails(member.id, day.isoDate);
                          const shift = member.shifts[day.key];
                          const isOff = !shift || shift.isOff;
                          const isPaidHoliday = Boolean(shift?.isPaidHoliday);
                          const isUnpaidLeave = Boolean(shift?.isUnpaidLeave);
                          const isSsp = Boolean(shift?.isSsp);
                          const breakdown = getShiftHoursBreakdown(shift, breakRules, member.isSalaried);
                          const catConfig = getCategoryConfig(shift?.categoryId);
                          const dayAvail = normalizeDayAvailability(member.availability?.[day.key]);
                          const overlayVis = getAvailabilityOverlayVisual(dayAvail);

                          return (
                            <td 
                              key={day.key}
                              onClick={() => {
                                if (isPublished) return;
                                setActiveCell({ staffId: member.id, dayKey: day.key });
                                if (shift && !isNonWorkedMarker(shift)) {
                                  setCustomStart(shift.start || '16:00');
                                  setCustomEnd(shift.end || '01:00');
                                  setCustomCategory(shift.categoryId || 'DEFAULT');
                                } else {
                                  setCustomCategory('DEFAULT');
                                }
                              }}
                              className={`${compactView ? 'p-0.5' : 'p-1 sm:p-1.5'} border-l border-slate-200/60 align-top relative group ${
                                isPublished ? 'cursor-default' : 'cursor-pointer'
                              }`}
                            >
                              {showAvailabilityOverlay && (
                                <>
                                  {overlayVis.overlay === 'FULL_OFF' && (
                                    <div className="absolute inset-0 bg-rose-500/20 border border-rose-300 pointer-events-none rounded-lg z-0" />
                                  )}
                                  {overlayVis.overlay === 'AM_UNAVAILABLE' && (
                                    <div className="absolute inset-y-0 left-0 w-1/2 bg-rose-500/15 border-r border-dashed border-rose-300 pointer-events-none rounded-l-lg z-0" />
                                  )}
                                  {overlayVis.overlay === 'PM_UNAVAILABLE' && (
                                    <div className="absolute inset-y-0 right-0 w-1/2 bg-rose-500/15 border-l border-dashed border-rose-300 pointer-events-none rounded-r-lg z-0" />
                                  )}
                                  {dayAvail.type === 'WINDOW' && isOff && !holiday && (
                                    <div className="hidden md:block absolute bottom-1 right-1.5 text-[8px] font-extrabold text-amber-800/80 pointer-events-none z-0">
                                      {format12Hour(dayAvail.start)}–{format12Hour(dayAvail.end)}
                                    </div>
                                  )}
                                </>
                              )}

                              <div className="relative z-0">
                                {holiday ? (
                                  compactView ? (
                                    <div className={`h-7 rounded-md px-1 border border-l-[3px] flex items-center justify-between text-[9px] font-bold ${
                                      holiday.status === 'approved'
                                        ? 'bg-[#ECFDF5] border-emerald-200 border-l-[#10B981] text-emerald-900'
                                        : 'bg-[#FFFBEB] border-amber-200 border-l-[#F59E0B] text-amber-900'
                                    }`}>
                                      <span>Hol</span>
                                      <Plane className="w-2.5 h-2.5" />
                                    </div>
                                  ) : holiday.status === 'approved' ? (
                                    <div className="h-8 md:h-12 rounded-lg p-1.5 bg-[#ECFDF5] border border-emerald-200/60 border-l-[3.5px] border-l-[#10B981] flex flex-col justify-center md:justify-between shadow-xs">
                                      <div className="flex items-center justify-between text-emerald-950 font-bold text-[10px] md:text-[11px]">
                                        <span>Holiday</span>
                                        <Plane className="w-3 h-3 md:w-3.5 md:h-3.5 text-emerald-600" />
                                      </div>
                                      <div className="hidden md:flex items-center justify-between text-[9px] font-extrabold uppercase tracking-wider text-emerald-700">
                                        <span>Approved</span>
                                        {holiday.totalClashes > 1 && (
                                          <span className="bg-emerald-200/70 text-emerald-900 px-1 rounded">
                                            #{holiday.queuePosition}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  ) : (
                                    <div className={`h-8 md:h-12 rounded-lg p-1.5 border border-l-[3.5px] flex flex-col justify-center md:justify-between shadow-xs ${
                                      holiday.isFirst 
                                        ? 'bg-[#FFFBEB] border-amber-200/60 border-l-[#F59E0B]' 
                                        : 'bg-[#FEF2F2] border-rose-200/60 border-l-[#EF4444]'
                                    }`}>
                                      <div className="flex items-center justify-between font-bold text-[10px] md:text-[11px]">
                                        <span className={holiday.isFirst ? 'text-amber-950' : 'text-rose-950'}>
                                          Holiday
                                        </span>
                                        <Plane className={`w-3 h-3 md:w-3.5 md:h-3.5 ${holiday.isFirst ? 'text-amber-600' : 'text-rose-500'}`} />
                                      </div>

                                      <div className="hidden md:flex items-center justify-between text-[9px] font-extrabold">
                                        <span className={holiday.isFirst ? 'text-amber-800' : 'text-rose-700'}>
                                          {holiday.isFirst ? '1st in Queue' : '2nd in Queue'}
                                        </span>
                                        <span className={`px-1 rounded text-[8px] font-black uppercase ${
                                          holiday.isFirst ? 'bg-amber-200 text-amber-900' : 'bg-rose-200 text-rose-900'
                                        }`}>
                                          #{holiday.queuePosition} of {holiday.totalClashes}
                                        </span>
                                      </div>
                                    </div>
                                  )
                                ) : isPaidHoliday ? (
                                  <div className={`${compactView ? 'h-7' : 'h-8 md:h-12'} rounded-lg px-1.5 py-1 md:p-1.5 bg-sky-50 border border-sky-200/80 border-l-[3px] md:border-l-[3.5px] border-l-sky-500 flex flex-col justify-center md:justify-between shadow-xs`}>
                                    <div className="flex items-center justify-between text-sky-950 font-bold text-[10px] md:text-[11px]">
                                      <span>Paid Hol</span>
                                      <Umbrella className="w-3 h-3 md:w-3.5 md:h-3.5 text-sky-600" />
                                    </div>
                                    <span className="hidden md:block text-[8.5px] font-extrabold text-sky-700 uppercase tracking-tight">
                                      Covered by accrual
                                    </span>
                                  </div>
                                ) : isUnpaidLeave ? (
                                  <div className={`${compactView ? 'h-7' : 'h-8 md:h-12'} rounded-lg px-1.5 py-1 md:p-1.5 bg-slate-100 border border-slate-200 border-l-[3px] md:border-l-[3.5px] border-l-slate-500 flex flex-col justify-center md:justify-between shadow-xs`}>
                                    <div className="flex items-center justify-between text-slate-800 font-bold text-[10px] md:text-[11px]">
                                      <span>Unpaid Leave</span>
                                      <Ban className="w-3 h-3 md:w-3.5 md:h-3.5 text-slate-500" />
                                    </div>
                                    <span className="hidden md:block text-[8.5px] font-bold text-slate-500 uppercase tracking-tight">
                                      Unpaid
                                    </span>
                                  </div>
                                ) : isSsp ? (
                                  <div className={`${compactView ? 'h-7' : 'h-8 md:h-12'} rounded-lg px-1.5 py-1 md:p-1.5 bg-rose-50/90 border border-rose-200 border-l-[3px] md:border-l-[3.5px] border-l-rose-500 flex flex-col justify-center md:justify-between shadow-xs`}>
                                    <div className="flex items-center justify-between text-rose-900 font-bold text-[10px] md:text-[11px]">
                                      <span>SSP 🤒</span>
                                    </div>
                                    <span className="hidden md:block text-[8.5px] font-bold text-rose-700 uppercase tracking-tight">
                                      Sick Pay
                                    </span>
                                  </div>
                                ) : isOff ? (
                                  <div className={`${compactView ? 'h-7 rounded-md' : 'h-8 md:h-12 rounded-lg'} border border-dashed border-slate-200 flex items-center justify-center text-slate-300 ${
                                    !isPublished ? 'group-hover:border-purple-300 group-hover:text-purple-500 group-hover:bg-purple-50/20' : ''
                                  } transition`}>
                                    {!isPublished && <Plus className="w-3 h-3" />}
                                  </div>
                                ) : compactView ? (
                                  <div
                                    style={{
                                      backgroundColor: catConfig.bg,
                                      borderLeftColor: catConfig.color,
                                      color: catConfig.text
                                    }}
                                    className="h-7 rounded-md px-1 border border-slate-200/50 border-l-[3px] flex items-center font-bold text-[9px] sm:text-[11px] truncate"
                                  >
                                    {getShiftCardDisplayText(shift)}
                                  </div>
                                ) : (
                                  <div 
                                    style={{ 
                                      backgroundColor: catConfig.bg,
                                      borderLeftColor: catConfig.color
                                    }}
                                    className="h-8 md:h-12 rounded-lg px-1.5 py-1 md:p-1.5 border border-slate-200/50 border-l-[3px] md:border-l-[3.5px] flex flex-col justify-center md:justify-between shadow-xs hover:shadow-sm transition"
                                  >
                                    <div style={{ color: catConfig.text }} className="font-bold text-[9.5px] md:text-[11px] leading-tight truncate">
                                      {getShiftCardDisplayText(shift)}
                                    </div>
                                    <div className="hidden md:flex items-center justify-between text-[9px] font-medium text-slate-600">
                                      <span>
                                        {breakdown.paidHours}h
                                        {!member.isSalaried && !breakRules.paid && breakdown.breakMinutes > 0 && (
                                          <span className="text-slate-400"> (-{breakdown.breakMinutes}m)</span>
                                        )}
                                      </span>
                                      {breakdown.breakMinutes > 0 && (
                                        <span
                                          className="flex items-center gap-0.5 text-slate-500"
                                          title={`${breakdown.breakMinutes}m ${member.isSalaried || breakRules.paid ? 'Paid' : 'Unpaid'} Break`}
                                        >
                                          <Coffee className="w-2.5 h-2.5 text-amber-600/80" />
                                          <span>{breakdown.breakMinutes}m</span>
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                )}
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })
                )}
              </tbody>

              <tfoot className="sticky bottom-0 z-20 border-t-2 border-slate-200 bg-slate-50 backdrop-blur shadow-[0_-4px_12px_rgba(15,23,42,0.06)] font-medium">
                <tr className="border-b border-slate-200/60">
                  <td className="p-1.5 sm:p-2.5 text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-slate-500 sticky left-0 bg-slate-50 z-20 border-r border-slate-200/80">
                    Daily Hrs
                  </td>
                  {currentViewWeek.daysArray.map(day => {
                    const metric = calculations.dailyMetrics[day.key];
                    return (
                      <td key={day.key} className="p-1.5 sm:p-2.5 border-l border-slate-200/60 text-center">
                        <div className="flex items-center justify-center gap-1">
                          <span className="font-bold text-slate-900 text-[11px] sm:text-xs">{metric.hours}h</span>
                          {metric.isHoursOver && (
                            <span className="text-[8px] sm:text-[9px] font-bold text-amber-700 bg-amber-100 px-1 rounded">
                              +{metric.hoursOverDiff.toFixed(0)}h
                            </span>
                          )}
                        </div>
                        <div className="hidden sm:block text-[9px] text-slate-400 font-normal">
                          target: {metric.targetHours}h
                        </div>
                      </td>
                    );
                  })}
                </tr>

                <tr className="border-b border-slate-200/60">
                  <td className="p-1.5 sm:p-2.5 text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-slate-500 sticky left-0 bg-slate-50 z-20 border-r border-slate-200/80">
                    <span className="font-extrabold text-slate-900">Gross (£)</span>
                  </td>
                  {currentViewWeek.daysArray.map(day => (
                    <td key={day.key} className="p-1 border-l border-slate-200/60">
                      <input
                        type="number"
                        step="50"
                        disabled={isPublished}
                        value={grossSales[day.key] || ''}
                        placeholder="0"
                        onChange={(e) => updateDailySales(day.key, e.target.value)}
                        className={`w-full text-center border rounded px-1 py-0.5 text-[11px] sm:text-xs font-bold ${
                          isPublished ? 'bg-slate-100 text-slate-500 cursor-not-allowed' : 'bg-white text-slate-900'
                        }`}
                      />
                    </td>
                  ))}
                </tr>

                <tr className="border-b border-slate-200/60 bg-purple-50/30">
                  <td className="p-1.5 sm:p-2.5 text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-slate-500 sticky left-0 bg-slate-50 z-20 border-r border-slate-200/80">
                    <span>Net (£)</span>
                  </td>
                  {currentViewWeek.daysArray.map(day => {
                    const metric = calculations.dailyMetrics[day.key];
                    return (
                      <td key={day.key} className="p-1.5 sm:p-2.5 border-l border-slate-200/60 text-center font-bold text-slate-700 text-[11px] sm:text-xs">
                        £{metric.netSales.toFixed(0)}
                      </td>
                    );
                  })}
                </tr>

                <tr>
                  <td className="p-1.5 sm:p-2.5 text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-slate-500 sticky left-0 bg-slate-50 z-20 border-r border-slate-200/80 rounded-bl-xl">
                    Labour %
                  </td>
                  {currentViewWeek.daysArray.map((day, idx) => {
                    const pct = calculations.dailyMetrics[day.key].labourPct;
                    const isGood = pct <= calculations.targetPct;
                    return (
                      <td key={day.key} className={`p-1.5 sm:p-2.5 border-l border-slate-200/60 text-center ${idx === 6 ? 'rounded-br-xl' : ''}`}>
                        <span className={`inline-block px-1 py-0.5 rounded text-[9px] sm:text-[10px] font-extrabold ${
                          pct === 0 ? 'text-slate-400' : isGood ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                        }`}>
                          {pct > 0 ? `${pct.toFixed(1)}%` : '—'}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {/* Commercial Bottom Deck */}
        <div className="max-w-[1400px] mx-auto bg-white rounded-xl shadow-sm border border-slate-200/80 p-3 sm:p-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-3 mb-4">
            <div className="p-2.5 sm:p-3 rounded-xl bg-slate-50 border border-slate-200/80">
              <div className="flex items-center justify-between text-slate-500 text-[10px] sm:text-[11px] font-bold uppercase tracking-wider mb-1">
                <span>Gross Takings</span>
                <Receipt className="w-3.5 h-3.5 text-slate-400" />
              </div>
              <div className="text-lg sm:text-xl font-black text-slate-900 tracking-tight">
                £{calculations.totalWeeklyGrossSales.toFixed(2)}
              </div>
              <div className="text-[10px] text-slate-400 font-medium mt-0.5">
                Inc. 20% VAT (£{(calculations.totalWeeklyGrossSales - calculations.totalWeeklyNetSales).toFixed(2)})
              </div>
            </div>

            <div className="p-2.5 sm:p-3 rounded-xl bg-slate-50 border border-slate-200/80">
              <div className="flex items-center justify-between text-slate-500 text-[10px] sm:text-[11px] font-bold uppercase tracking-wider mb-1">
                <span>Net Sales</span>
                <DollarSign className="w-3.5 h-3.5 text-slate-400" />
              </div>
              <div className="text-lg sm:text-xl font-black text-purple-900 tracking-tight">
                £{calculations.totalWeeklyNetSales.toFixed(2)}
              </div>
              <div className="text-[10px] text-slate-400 font-medium mt-0.5">
                Break-even @ {calculations.targetPct}%: <strong>£{calculations.breakEvenGrossSales.toFixed(0)} Gross</strong>
              </div>
            </div>

            <div className="p-2.5 sm:p-3 rounded-xl bg-slate-50 border border-slate-200/80">
              <div className="flex items-center justify-between text-slate-500 text-[10px] sm:text-[11px] font-bold uppercase tracking-wider mb-1">
                <span>Base vs. Loaded</span>
                <Clock className="w-3.5 h-3.5 text-slate-400" />
              </div>
              <div className="text-lg sm:text-xl font-black text-slate-900 tracking-tight">
                £{calculations.totalEmployerCost.toFixed(2)}
              </div>
              <div className="text-[10px] text-slate-500 font-medium mt-0.5">
                Base: <strong>£{calculations.totalGrossWage.toFixed(2)}</strong> ({calculations.rawWagePct.toFixed(1)}%) • {calculations.totalWeeklyHours}h
              </div>
            </div>

            <div className={`p-2.5 sm:p-3 rounded-xl border ${
              calculations.overallLabourPct <= calculations.targetPct 
                ? 'bg-emerald-50/70 border-emerald-200' 
                : 'bg-rose-50/70 border-rose-200'
            }`}>
              <div className="flex items-center justify-between text-[10px] sm:text-[11px] font-bold uppercase tracking-wider mb-1">
                <span className={calculations.overallLabourPct <= calculations.targetPct ? 'text-emerald-900' : 'text-rose-900'}>
                  Loaded Labour %
                </span>
                <TrendingUp className={`w-3.5 h-3.5 ${calculations.overallLabourPct <= calculations.targetPct ? 'text-emerald-600' : 'text-rose-600'}`} />
              </div>
              <div className={`text-lg sm:text-xl font-black tracking-tight ${
                calculations.overallLabourPct <= calculations.targetPct ? 'text-emerald-950' : 'text-rose-950'
              }`}>
                {calculations.overallLabourPct.toFixed(1)}%
              </div>
              <div className="text-[10px] font-semibold mt-0.5 flex items-center justify-between">
                <span className={calculations.overallLabourPct <= calculations.targetPct ? 'text-emerald-700' : 'text-rose-700'}>
                  {calculations.overallLabourPct <= calculations.targetPct
                    ? `✓ Under ${calculations.targetPct}%`
                    : `⚠️ Over ${calculations.targetPct}%`}
                </span>
                <span className="text-slate-600">
                  Margin: <strong>{calculations.achievedNetMarginPct.toFixed(1)}%</strong>
                </span>
              </div>
            </div>
          </div>

          {activeMode === 'ACTUAL' && projectedSummary && (
            <div className="mb-4 p-3 bg-purple-50/60 border border-purple-200 rounded-xl text-xs flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-extrabold text-purple-950 block">Actual vs. Projected Variance ({currentViewWeek.weekId})</span>
                <span className="text-[11px] text-purple-700">
                  Projected Loaded Labour: <strong>£{projectedSummary.totalEmployerCost.toFixed(2)}</strong> ({projectedSummary.totalHours}h) • Actual: <strong>£{calculations.totalEmployerCost.toFixed(2)}</strong> ({calculations.totalWeeklyHours}h)
                </span>
              </div>
              <div className="text-right">
                {(() => {
                  const variance = calculations.totalEmployerCost - projectedSummary.totalEmployerCost;
                  return (
                    <span className={`font-extrabold px-2.5 py-1 rounded-lg ${
                      variance <= 0 ? 'bg-emerald-100 text-emerald-900' : 'bg-rose-100 text-rose-900'
                    }`}>
                      Cost Variance: {variance > 0 ? '+' : ''}£{variance.toFixed(2)}
                    </span>
                  );
                })()}
              </div>
            </div>
          )}

          <div className="pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center justify-between gap-1 pb-2 mb-2">
              <span className="font-extrabold text-slate-900 text-xs sm:text-sm flex items-center gap-1.5">
                <DollarSign className="w-4 h-4 text-purple-600" />
                Itemized Payroll Breakdown
              </span>
              <span className="hidden md:inline text-[11px] text-slate-500 font-medium">
                Operational management estimate • NLW Floor: £{Number(payrollRates.nlwRate).toFixed(2)}/hr
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px] md:text-xs">
                <thead>
                  <tr className="text-slate-400 font-bold text-[9.5px] md:text-[10px] uppercase border-b border-slate-100">
                    <th className="pb-1.5">Staff</th>
                    <th className="pb-1.5">Hrs</th>
                    <th className="hidden md:table-cell pb-1.5">Rate</th>
                    <th className="pb-1.5">Base</th>
                    <th className="md:hidden pb-1.5">On-Costs</th>
                    <th className="hidden md:table-cell pb-1.5">NI</th>
                    <th className="hidden md:table-cell pb-1.5">Pension</th>
                    <th className="hidden md:table-cell pb-1.5">Holiday</th>
                    <th className="hidden md:table-cell pb-1.5">Basis</th>
                    <th className="pb-1.5 text-right font-black text-slate-900">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {calculations.staffStats.map(s => (
                    <tr key={s.id} className="text-slate-700 hover:bg-slate-50/50">
                      <td className="py-1.5 md:py-2 font-bold text-slate-900 flex items-center gap-1">
                        <span className="truncate max-w-[90px] md:max-w-none">{s.name}</span>
                        {s.isSalaried && (
                          <span className="hidden md:inline text-[9px] font-black px-1.5 rounded bg-purple-50 text-purple-800">
                            Salary
                          </span>
                        )}
                        {s.isCoverOnly && (
                          <span className="hidden md:inline text-[9px] font-black px-1.5 rounded bg-sky-50 text-sky-800">
                            Cover
                          </span>
                        )}
                        {s.isNlwBreach && (
                          <span
                            className="text-[9px] font-black px-1.5 rounded bg-rose-100 text-rose-800"
                            title={`Implied £${s.impliedActualHourlyRate.toFixed(2)}/hr is below £${Number(payrollRates.nlwRate).toFixed(2)}/hr NLW`}
                          >
                            NLW Alert (£{s.impliedActualHourlyRate.toFixed(2)}/h)
                          </span>
                        )}
                      </td>
                      <td className="py-1.5 md:py-2">{s.totalHours}h</td>
                      <td className="hidden md:table-cell py-2 text-slate-500">£{s.effectiveRate.toFixed(2)}/h</td>
                      <td className="py-1.5 md:py-2 font-semibold">£{s.gross.toFixed(2)}</td>
                      <td className="md:hidden py-1.5 text-slate-600">£{s.onCostAmount.toFixed(2)}</td>
                      <td className="hidden md:table-cell py-2 text-slate-600">£{s.ni.toFixed(2)}</td>
                      <td className="hidden md:table-cell py-2 text-slate-600">£{s.pension.toFixed(2)}</td>
                      <td className="hidden md:table-cell py-2 text-slate-600">£{s.holiday.toFixed(2)}</td>
                      <td className="hidden md:table-cell py-2">
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          s.isCustomOnCost 
                            ? 'bg-purple-50 text-purple-800 border border-purple-200/70' 
                            : 'bg-slate-100 text-slate-600'
                        }`}>
                          {s.basisLabel}
                        </span>
                      </td>
                      <td className="py-1.5 md:py-2 text-right font-bold text-slate-900">£{s.totalCost.toFixed(2)}</td>
                    </tr>
                  ))}
                  <tr className="border-t-2 border-slate-900 font-extrabold text-slate-900 bg-slate-50/50">
                    <td className="py-2">TOTALS</td>
                    <td className="py-2">{calculations.totalWeeklyHours}h</td>
                    <td className="hidden md:table-cell py-2">-</td>
                    <td className="py-2">£{calculations.totalGrossWage.toFixed(2)}</td>
                    <td className="md:hidden py-2">
                      £{(calculations.totalNi + calculations.totalPension + calculations.totalHolidayAccrual).toFixed(2)}
                    </td>
                    <td className="hidden md:table-cell py-2">£{calculations.totalNi.toFixed(2)}</td>
                    <td className="hidden md:table-cell py-2">£{calculations.totalPension.toFixed(2)}</td>
                    <td className="hidden md:table-cell py-2">£{calculations.totalHolidayAccrual.toFixed(2)}</td>
                    <td className="hidden md:table-cell py-2 text-[10px] text-slate-500">
                      {calculations.totalGrossWage > 0 ? `${(((calculations.totalEmployerCost - calculations.totalGrossWage) / calculations.totalGrossWage) * 100).toFixed(1)}% Avg` : '-'}
                    </td>
                    <td className="py-2 text-right text-purple-900 text-xs md:text-sm">£{calculations.totalEmployerCost.toFixed(2)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      {/* --- UNIFIED DOWNLOAD MODAL --- */}
      {showDownloadModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-md p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
              <div className="font-extrabold text-slate-900 text-base flex items-center gap-2">
                <Download className="w-5 h-5 text-purple-600" />
                <span>Download Report</span>
              </div>
              <button onClick={() => setShowDownloadModal(false)} className="p-1 rounded-lg hover:bg-slate-100 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl mb-4 text-xs font-extrabold">
              <button
                type="button"
                onClick={() => setDownloadFormat('PDF')}
                className={`py-2 rounded-lg transition flex items-center justify-center gap-1.5 ${
                  downloadFormat === 'PDF'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>PDF Document</span>
              </button>
              <button
                type="button"
                onClick={() => setDownloadFormat('EXCEL')}
                className={`py-2 rounded-lg transition flex items-center justify-center gap-1.5 ${
                  downloadFormat === 'EXCEL'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Excel (.CSV)</span>
              </button>
            </div>

            <div className="space-y-2.5">
              <button
                onClick={() => triggerReportDownload('STAFF')}
                disabled={isExporting}
                className="w-full p-3.5 bg-slate-50 hover:bg-purple-50 border border-slate-200 hover:border-purple-300 rounded-2xl text-left transition flex items-center justify-between group"
              >
                <div>
                  <div className="font-bold text-slate-900 text-xs">1. Staff Schedule (Clean)</div>
                  <div className="text-[11px] text-slate-400">
                    Clean rota grid for sharing with team ({downloadFormat}).
                  </div>
                </div>
                <Download className="w-4 h-4 text-slate-400 group-hover:text-purple-600 shrink-0 ml-2" />
              </button>

              <button
                onClick={() => triggerReportDownload('FINANCIAL')}
                disabled={isExporting}
                className="w-full p-3.5 bg-slate-50 hover:bg-purple-50 border border-slate-200 hover:border-purple-300 rounded-2xl text-left transition flex items-center justify-between group"
              >
                <div>
                  <div className="font-bold text-slate-900 text-xs">2. Complete Financial Breakdown</div>
                  <div className="text-[11px] text-slate-400">
                    Gross Takings, Net Sales, Base Pay, NI, Pension & Holiday ({downloadFormat}).
                  </div>
                </div>
                <Download className="w-4 h-4 text-slate-400 group-hover:text-purple-600 shrink-0 ml-2" />
              </button>

              <button
                onClick={() => triggerReportDownload('VARIANCE_REPORT')}
                disabled={isExporting}
                className="w-full p-3.5 bg-purple-50/60 hover:bg-purple-100/80 border border-purple-200 hover:border-purple-400 rounded-2xl text-left transition flex items-center justify-between group"
              >
                <div>
                  <div className="font-bold text-purple-950 text-xs flex items-center gap-1.5">
                    <GitCompare className="w-3.5 h-3.5 text-purple-700" />
                    <span>3. Financial Audit + Actual vs. Projected Variance</span>
                  </div>
                  <div className="text-[11px] text-purple-800/80 mt-0.5">
                    Full financial breakdown + side-by-side variance ({downloadFormat}).
                  </div>
                </div>
                <Download className="w-4 h-4 text-purple-600 shrink-0 ml-2" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* --- RIGHT-SIDE PREFERENCES DRAWER (SIDEBAR) --- */}
      {showSettings && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex justify-end z-50">
          <div className="bg-white h-full w-full max-w-2xl shadow-2xl border-l border-slate-200 p-4 sm:p-6 flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-slate-900 text-white flex items-center justify-center font-bold">
                  <Sliders className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="font-extrabold text-slate-900 text-sm">{activeVenue.venue_name} Preferences</h2>
                  <p className="text-[10px] text-slate-400 font-medium">Roster, Skill Tiers, Availability, Shift Rules & Rates</p>
                </div>
              </div>
              <button onClick={() => setShowSettings(false)} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl mb-4 text-[10px] sm:text-[11px] font-bold">
              {[
                { id: 'STAFF', label: 'Roster & Roles' },
                { id: 'COVER_POOL', label: `Cover (${coverPoolStaff.length})` },
                { id: 'AVAILABILITY', label: `Availability${availabilityDirty ? ' *' : ''}` },
                { id: 'CATEGORIES', label: `Categories${categoriesDirty ? ' *' : ''}` },
                { id: 'PRESETS', label: `Presets${presetsDirty ? ' *' : ''}` },
                { id: 'SHIFT_RULES', label: 'Shift Rules' },
                { id: 'HOLIDAY_RULES', label: 'Holiday Rules' },
                { id: 'BREAKS', label: 'Breaks' },
                { id: 'BENCHMARKS', label: 'Targets & Rates' }
              ].map((t) => (
                <button
                  key={t.id}
                  onClick={() => setSettingsTab(t.id)}
                  className={`py-1 px-2 rounded-lg transition ${
                    settingsTab === t.id ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto pr-1">
              {settingsTab === 'STAFF' && (
                <div>
                  <div className="mb-3 p-2.5 bg-slate-50 border border-slate-200/80 rounded-xl flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-slate-600 truncate">
                      PIN Link: <code className="text-purple-700">/userlogin?venue={activeVenue.holiday_slug}</code>
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyPinPortalLink}
                      className="px-2.5 py-1 bg-slate-900 text-white font-bold rounded-lg text-[10px] flex items-center gap-1 shrink-0"
                    >
                      {copiedPinLink ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedPinLink ? 'Copied' : 'Copy Link'}</span>
                    </button>
                  </div>

                  <form onSubmit={handleAddNewStaff} className="p-3 bg-slate-50 border border-slate-200/80 rounded-2xl mb-4 text-xs">
                    <div className="font-extrabold text-slate-800 mb-2 flex items-center gap-1.5">
                      <UserPlus className="w-3.5 h-3.5 text-purple-600" />
                      <span>Add Team Member</span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-2.5">
                      <div>
                        <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Name</label>
                        <input
                          type="text"
                          required
                          placeholder="Name"
                          value={newStaffName}
                          onChange={(e) => setNewStaffName(e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-xl p-2 font-bold text-slate-800"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">4-Digit PIN</label>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={4}
                          placeholder="Auto / 1234"
                          value={newStaffPin}
                          onChange={(e) => setNewStaffPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                          className="w-full bg-white border border-slate-200 rounded-xl p-2 font-mono font-bold text-slate-800"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">PIN Role</label>
                        <select
                          value={newStaffRole}
                          onChange={(e) => setNewStaffRole(e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-xl p-2 font-bold text-slate-800"
                        >
                          <option value="user">User (Holidays)</option>
                          <option value="admin">Admin (Log Hours)</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Experience Tier</label>
                        <select
                          value={newStaffSkillTier}
                          onChange={(e) => setNewStaffSkillTier(e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-xl p-2 font-bold text-slate-800"
                        >
                          <option value="senior">Senior / Anchor</option>
                          <option value="standard">Standard</option>
                          <option value="trainee">Trainee / Junior</option>
                        </select>
                      </div>
                    </div>

                    <div className="p-2 bg-white border border-slate-200/70 rounded-xl mb-2.5 flex flex-wrap items-center justify-between gap-2">
                      <label className={`flex items-center gap-1.5 cursor-pointer font-bold text-[11px] ${newStaffIsCoverOnly ? 'text-slate-400' : 'text-slate-800'}`}>
                        <input
                          type="checkbox"
                          disabled={newStaffIsCoverOnly}
                          checked={!newStaffIsCoverOnly && newStaffIsSalaried}
                          onChange={(e) => setNewStaffIsSalaried(e.target.checked)}
                          className="rounded border-slate-300 text-purple-600"
                        />
                        <span>Salaried</span>
                      </label>

                      <label className="flex items-center gap-1.5 cursor-pointer font-bold text-[11px] text-amber-900">
                        <input
                          type="checkbox"
                          checked={newStaffIsKeyholder}
                          onChange={(e) => setNewStaffIsKeyholder(e.target.checked)}
                          className="rounded border-slate-300 text-amber-600"
                        />
                        <KeyRound className="w-3 h-3 text-amber-600" />
                        <span>Keyholder / Supervisor</span>
                      </label>

                      <label className="flex items-center gap-1.5 cursor-pointer font-bold text-[11px] text-purple-900">
                        <input
                          type="checkbox"
                          checked={newStaffIsCoverOnly}
                          onChange={(e) => {
                            setNewStaffIsCoverOnly(e.target.checked);
                            if (e.target.checked) setNewStaffIsSalaried(false);
                          }}
                          className="rounded border-slate-300 text-purple-600"
                        />
                        <span>Cover Pool Only</span>
                      </label>
                    </div>

                    {categories.length > 0 && (
                      <div className="p-2 bg-white border border-slate-200/70 rounded-xl mb-2.5">
                        <span className="text-[10px] font-bold text-slate-400 uppercase block mb-1">
                          Qualified Shift Categories (Leave unticked = Any)
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {categories.map((cat) => {
                            const active = newStaffQualifiedCategories.includes(cat.id);
                            return (
                              <button
                                key={cat.id}
                                type="button"
                                onClick={() => toggleNewStaffQualCategory(cat.id)}
                                className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition ${
                                  active
                                    ? 'bg-slate-900 text-white border-slate-900'
                                    : 'bg-slate-50 text-slate-600 border-slate-200'
                                }`}
                              >
                                {cat.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {!newStaffIsCoverOnly && newStaffIsSalaried ? (
                      <div className="grid grid-cols-2 gap-2 mb-2.5">
                        <div>
                          <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Annual Salary (£/yr)</label>
                          <input
                            type="number"
                            required
                            value={newStaffSalary}
                            onChange={(e) => setNewStaffSalary(e.target.value)}
                            className="w-full bg-white border border-slate-200 rounded-xl p-2 font-bold"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Contract Hrs / Wk</label>
                          <input
                            type="number"
                            required
                            value={newStaffContractHours}
                            onChange={(e) => setNewStaffContractHours(e.target.value)}
                            className="w-full bg-white border border-slate-200 rounded-xl p-2 font-bold"
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-2 mb-2.5">
                        <div>
                          <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Hourly Rate (£/hr)</label>
                          <input
                            type="number"
                            step="0.05"
                            required
                            value={newStaffRate}
                            onChange={(e) => setNewStaffRate(e.target.value)}
                            className="w-full bg-white border border-slate-200 rounded-xl p-2 font-bold"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Target Hrs / Wk</label>
                          <input
                            type="number"
                            value={newStaffTargetHours}
                            onChange={(e) => setNewStaffTargetHours(e.target.value)}
                            className="w-full bg-white border border-slate-200 rounded-xl p-2 font-bold"
                          />
                        </div>
                      </div>
                    )}

                    {!newStaffIsCoverOnly && (
                      <div className="p-2 bg-white border border-slate-200/70 rounded-xl mb-3">
                        <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                          On-Cost Rule
                        </label>
                        <div className="flex gap-2">
                          <select
                            value={newStaffOnCostPreset}
                            onChange={(e) => setNewStaffOnCostPreset(e.target.value)}
                            className="flex-1 bg-slate-50 border border-slate-200 rounded-xl p-1.5 font-bold text-slate-800"
                          >
                            {ON_COST_PRESETS.map(p => (
                              <option key={p.id} value={p.id}>{p.label}</option>
                            ))}
                          </select>
                          {newStaffOnCostPreset === 'CUSTOM' && (
                            <input
                              type="number"
                              step="0.1"
                              required
                              value={newStaffCustomOnCost}
                              onChange={(e) => setNewStaffCustomOnCost(e.target.value)}
                              className="w-20 bg-slate-50 border border-slate-200 rounded-xl p-1.5 font-bold"
                            />
                          )}
                        </div>
                      </div>
                    )}

                    <button
                      type="submit"
                      className="w-full py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl transition flex items-center justify-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Save Team Member</span>
                    </button>
                  </form>

                  <div className="space-y-2">
                    {venueStaffList.filter(s => !s.is_cover_only).map(member => {
                      const hasOverride = member.on_cost_pct !== null && member.on_cost_pct !== undefined;
                      const hasHashedPin = Boolean(member.pin_hash || member.pin_code);
                      const quals = Array.isArray(member.qualified_categories) ? member.qualified_categories : [];
                      return (
                        <div key={member.id} className="p-2.5 bg-white border border-slate-200/80 rounded-xl flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-extrabold text-slate-900">{member.name}</span>
                              {member.is_keyholder && (
                                <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 flex items-center gap-0.5">
                                  <KeyRound className="w-2.5 h-2.5" /> Keyholder
                                </span>
                              )}
                              <span className={`text-[9px] font-black uppercase px-1.5 py-0.5 rounded ${
                                member.skill_tier === 'senior'
                                  ? 'bg-purple-100 text-purple-900'
                                  : member.skill_tier === 'trainee'
                                  ? 'bg-amber-50 text-amber-800'
                                  : 'bg-slate-100 text-slate-600'
                              }`}>
                                {member.skill_tier || 'standard'}
                              </span>
                              <span className={`text-[9px] font-mono font-black px-1.5 py-0.5 rounded ${
                                hasHashedPin ? 'bg-slate-900 text-white' : 'bg-amber-100 text-amber-800'
                              }`}>
                                {hasHashedPin ? 'PIN ••••' : 'NO PIN'}
                              </span>
                              <span className="text-[9px] font-semibold text-slate-500">
                                {member.is_salaried ? `£${Number(member.annual_salary).toLocaleString()}/yr` : `£${Number(member.rate).toFixed(2)}/hr`}
                                {hasOverride ? ` • ${Number(member.on_cost_pct).toFixed(1)}%` : ''}
                              </span>
                            </div>
                            {quals.length > 0 && (
                              <div className="flex flex-wrap gap-1 mt-1">
                                {quals.map((qid) => {
                                  const catObj = categories.find((c) => c.id === qid);
                                  if (!catObj) return null;
                                  return (
                                    <span
                                      key={qid}
                                      className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-slate-100 text-slate-700"
                                    >
                                      {catObj.label}
                                    </span>
                                  );
                                })}
                              </div>
                            )}
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              onClick={() => openEditStaffModal(member)}
                              className="p-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg"
                              title="Edit"
                            >
                              <Edit2 className="w-3 h-3" />
                            </button>
                            <button
                              onClick={() => handlePermanentDeleteStaff(member.id, member.name)}
                              className="p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-lg"
                              title="Delete"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {settingsTab === 'COVER_POOL' && (
                <div className="space-y-3 text-xs">
                  {coverPoolStaff.length === 0 ? (
                    <div className="py-12 text-center text-xs text-slate-400">
                      No cover staff yet. Add one in Roster & Roles and check "Cover Pool Only".
                    </div>
                  ) : (
                    coverPoolStaff.map(cover => (
                      <div key={cover.id} className="p-3 bg-white border border-slate-200/80 rounded-xl flex items-center justify-between">
                        <div>
                          <span className="font-extrabold text-slate-900">{cover.name}</span>
                          <div className="text-[11px] text-slate-500">£{Number(cover.rate).toFixed(2)}/hr</div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => handleAddCoverToThisWeek(cover)}
                            className="px-2.5 py-1 bg-slate-900 text-white font-bold rounded-lg text-[11px] flex items-center gap-1"
                          >
                            <UserCheck className="w-3 h-3" />
                            <span>Add</span>
                          </button>
                          <button
                            onClick={() => handlePermanentDeleteStaff(cover.id, cover.name)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {settingsTab === 'AVAILABILITY' && (
                <div className="space-y-3 text-xs">
                  <div className="flex items-center justify-between bg-slate-50 border border-slate-200/80 rounded-xl p-2.5">
                    <span className="text-[11px] text-slate-600 font-medium">
                      Set each worker's daily availability to <strong>All Day</strong>, <strong>Off</strong>, or a <strong>Start–End</strong> window.
                    </span>
                    <button
                      type="button"
                      onClick={handleSaveAllAvailabilityToDb}
                      className={`px-3 py-1.5 rounded-lg font-extrabold text-[11px] flex items-center gap-1 shrink-0 transition ${
                        availabilityDirty
                          ? 'bg-purple-600 hover:bg-purple-700 text-white shadow-xs'
                          : 'bg-slate-900 hover:bg-slate-800 text-white'
                      }`}
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{availabilityDirty ? 'Save Changes' : 'Save Availability'}</span>
                    </button>
                  </div>

                  {venueStaffList.filter(s => !s.is_cover_only).length === 0 ? (
                    <div className="py-12 text-center text-slate-400">No core staff added yet.</div>
                  ) : (
                    venueStaffList.filter(s => !s.is_cover_only).map(member => {
                      const weekAvail = normalizeWeekAvailability(member.availability);
                      return (
                        <div key={member.id} className="p-3 bg-white border border-slate-200/80 rounded-2xl space-y-2">
                          <div className="font-extrabold text-slate-900 text-xs">{member.name}</div>
                          <div className="divide-y divide-slate-100">
                            {['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map(day => {
                              const cur = weekAvail[day];
                              return (
                                <div key={day} className="py-1.5 flex flex-wrap items-center justify-between gap-2">
                                  <span className="w-10 text-[10px] font-black uppercase text-slate-500">
                                    {day}
                                  </span>

                                  <div className="inline-flex bg-slate-100 p-0.5 rounded-lg text-[10px] font-extrabold">
                                    <button
                                      type="button"
                                      onClick={() => handleUpdateStaffDayAvailability(member.id, day, { type: 'ALL_DAY' })}
                                      className={`px-2 py-1 rounded-md transition ${
                                        cur.type === 'ALL_DAY'
                                          ? 'bg-emerald-600 text-white shadow-2xs'
                                          : 'text-slate-600 hover:text-slate-900'
                                      }`}
                                    >
                                      All Day
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleUpdateStaffDayAvailability(member.id, day, { type: 'WINDOW' })}
                                      className={`px-2 py-1 rounded-md transition ${
                                        cur.type === 'WINDOW'
                                          ? 'bg-purple-600 text-white shadow-2xs'
                                          : 'text-slate-600 hover:text-slate-900'
                                      }`}
                                    >
                                      Set Hours
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleUpdateStaffDayAvailability(member.id, day, { type: 'OFF' })}
                                      className={`px-2 py-1 rounded-md transition ${
                                        cur.type === 'OFF'
                                          ? 'bg-rose-600 text-white shadow-2xs'
                                          : 'text-slate-600 hover:text-slate-900'
                                      }`}
                                    >
                                      Off
                                    </button>
                                  </div>

                                  {cur.type === 'WINDOW' ? (
                                    <div className="flex items-center gap-1.5">
                                      <input
                                        type="time"
                                        value={cur.start || '12:00'}
                                        onChange={(e) =>
                                          handleUpdateStaffDayAvailability(member.id, day, { start: e.target.value })
                                        }
                                        className="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-[11px] font-bold text-slate-900"
                                      />
                                      <span className="text-slate-400 font-bold">–</span>
                                      <input
                                        type="time"
                                        value={cur.end || '01:00'}
                                        onChange={(e) =>
                                          handleUpdateStaffDayAvailability(member.id, day, { end: e.target.value })
                                        }
                                        className="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-[11px] font-bold text-slate-900"
                                      />
                                    </div>
                                  ) : (
                                    <span className="text-[10px] font-semibold text-slate-400">
                                      {cur.type === 'ALL_DAY' ? 'Available all day' : 'Unavailable'}
                                    </span>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })
                  )}

                  {venueStaffList.filter(s => !s.is_cover_only).length > 0 && (
                    <button
                      type="button"
                      onClick={handleSaveAllAvailabilityToDb}
                      className={`w-full py-2.5 font-bold rounded-xl transition flex items-center justify-center gap-1.5 ${
                        availabilityDirty
                          ? 'bg-purple-600 hover:bg-purple-700 text-white'
                          : 'bg-slate-900 hover:bg-slate-800 text-white'
                      }`}
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>Save Availability</span>
                    </button>
                  )}
                </div>
              )}

              {settingsTab === 'CATEGORIES' && (
                <div className="space-y-4 text-xs">
                  <form onSubmit={handleAddCategory} className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-end gap-2">
                    <div className="flex-1">
                      <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Category Name</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Opens, Closes, Swings, Delivery, Admin..."
                        value={newCatLabel}
                        onChange={(e) => setNewCatLabel(e.target.value)}
                        className="w-full bg-white border border-slate-200 rounded-xl p-2 font-bold text-slate-800"
                      />
                    </div>
                    <input
                      type="color"
                      value={newCatColor}
                      onChange={(e) => setNewCatColor(e.target.value)}
                      className="h-9 w-11 rounded cursor-pointer border border-slate-200"
                    />
                    <button type="submit" className="px-3.5 py-2 bg-slate-800 text-white font-bold rounded-xl">
                      Add
                    </button>
                  </form>

                  {categories.length === 0 ? (
                    <div className="py-10 text-center text-slate-400 border border-dashed border-slate-200 rounded-xl">
                      No custom categories configured. Shifts use the pale-blue Default style unless you add and save your own.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {categories.map(cat => {
                        const isEditing = editingCategoryId === cat.id;
                        return (
                          <div key={cat.id} className="p-2.5 bg-white border border-slate-200/80 rounded-xl flex items-center justify-between">
                            {isEditing ? (
                              <div className="flex items-center gap-2 flex-1 mr-2">
                                <input
                                  type="color"
                                  value={editCategoryColor}
                                  onChange={(e) => setEditCategoryColor(e.target.value)}
                                  className="h-7 w-9 rounded cursor-pointer"
                                />
                                <input
                                  type="text"
                                  value={editCategoryLabel}
                                  onChange={(e) => setEditCategoryLabel(e.target.value)}
                                  className="flex-1 bg-slate-50 border border-slate-200 rounded-lg p-1.5 font-bold"
                                />
                                <button type="button" onClick={() => handleSaveEditCategory(cat.id)} className="p-1.5 bg-emerald-600 text-white rounded-lg">
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                                <button type="button" onClick={() => setEditingCategoryId(null)} className="p-1.5 bg-slate-100 text-slate-600 rounded-lg">
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <>
                                <div className="flex items-center gap-2">
                                  <span className="w-3.5 h-3.5 rounded-full" style={{ backgroundColor: cat.color }} />
                                  <span className="font-extrabold text-slate-900">{cat.label}</span>
                                </div>
                                <div className="flex items-center gap-1">
                                  <button type="button" onClick={() => handleStartEditCategory(cat)} className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg">
                                    <Edit2 className="w-3.5 h-3.5" />
                                  </button>
                                  <button type="button" onClick={() => handleRemoveCategory(cat.id)} className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg">
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleSaveCategoriesToDb}
                    className={`w-full py-2.5 font-bold rounded-xl transition flex items-center justify-center gap-1.5 ${
                      categoriesDirty
                        ? 'bg-purple-600 hover:bg-purple-700 text-white shadow-sm'
                        : 'bg-slate-900 hover:bg-slate-800 text-white'
                    }`}
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{categoriesDirty ? 'Save Category Changes' : 'Save Categories'}</span>
                  </button>
                </div>
              )}

              {settingsTab === 'PRESETS' && (
                <div className="space-y-4 text-xs">
                  <div className="p-3 bg-purple-50/60 border border-purple-200 rounded-xl flex items-center justify-between gap-2">
                    <div>
                      <span className="font-extrabold text-purple-950 block">Shift Card Display</span>
                      <span className="text-[11px] text-purple-800">Show shift times or label name.</span>
                    </div>
                    <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-purple-200 shrink-0 font-bold">
                      <button
                        type="button"
                        onClick={() => handleToggleShiftDisplayMode('TIME')}
                        className={`px-2 py-1 rounded-lg text-[10px] ${
                          shiftDisplayMode === 'TIME' ? 'bg-slate-900 text-white' : 'text-slate-600'
                        }`}
                      >
                        Time
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleShiftDisplayMode('LABEL')}
                        className={`px-2 py-1 rounded-lg text-[10px] ${
                          shiftDisplayMode === 'LABEL' ? 'bg-slate-900 text-white' : 'text-slate-600'
                        }`}
                      >
                        Label
                      </button>
                    </div>
                  </div>

                  <form onSubmit={handleAddPreset} className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div className="sm:col-span-2">
                        <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Shift Label</label>
                        <input
                          type="text"
                          required
                          placeholder="e.g. Open 10-6 / Close"
                          value={newPresetLabel}
                          onChange={(e) => setNewPresetLabel(e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-xl p-2 font-bold"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Day</label>
                        <select
                          value={presetDayTarget}
                          onChange={(e) => setPresetDayTarget(e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-xl p-2 font-bold"
                        >
                          <option value="default">Default</option>
                          <option value="mon">Mon</option>
                          <option value="tue">Tue</option>
                          <option value="wed">Wed</option>
                          <option value="thu">Thu</option>
                          <option value="fri">Fri</option>
                          <option value="sat">Sat</option>
                          <option value="sun">Sun</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Category</label>
                      <select
                        value={newPresetCategory}
                        onChange={(e) => setNewPresetCategory(e.target.value)}
                        className="w-full bg-white border border-slate-200 rounded-xl p-2 font-semibold"
                      >
                        <option value="DEFAULT">Default (Pale Blue)</option>
                        {categories.map(c => (
                          <option key={c.id} value={c.id}>{c.label}</option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <QuickTimePad label="Start" value24={newPresetStart} onChange24={setNewPresetStart} />
                      <QuickTimePad label="End" value24={newPresetEnd} onChange24={setNewPresetEnd} />
                    </div>

                    <button type="submit" className="w-full py-2 bg-slate-800 text-white font-bold rounded-xl">
                      Add Preset to List
                    </button>
                  </form>

                  {Object.values(presetsByDay).every((arr) => !arr || arr.length === 0) ? (
                    <div className="py-8 text-center text-slate-400 border border-dashed border-slate-200 rounded-xl">
                      No custom presets configured for this venue yet.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {Object.keys(presetsByDay).map(dayKey => {
                        const list = presetsByDay[dayKey] || [];
                        if (list.length === 0) return null;
                        return (
                          <div key={dayKey} className="p-2.5 bg-white border border-slate-200/80 rounded-xl">
                            <span className="font-extrabold text-slate-900 uppercase text-[10px] block mb-1.5">
                              {dayKey}
                            </span>
                            <div className="space-y-1">
                              {list.map((p, idx) => {
                                const cat = getCategoryConfig(p.categoryId);
                                return (
                                  <div key={idx} className="p-1.5 bg-slate-50 border border-slate-200/60 rounded-lg flex items-center justify-between text-xs">
                                    <div className="flex items-center gap-2 truncate">
                                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: cat.color }} />
                                      <span className="font-bold text-slate-800 truncate">{p.label}</span>
                                      {p.start && p.end && (
                                        <span className="text-[10px] text-slate-400 shrink-0">
                                          ({format12Hour(p.start)}–{format12Hour(p.end)})
                                        </span>
                                      )}
                                    </div>
                                    <button type="button" onClick={() => handleRemovePreset(dayKey, idx)} className="p-1 text-slate-400 hover:text-rose-600">
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleSavePresetsToDb}
                    className={`w-full py-2.5 font-bold rounded-xl transition flex items-center justify-center gap-1.5 ${
                      presetsDirty
                        ? 'bg-purple-600 hover:bg-purple-700 text-white shadow-sm'
                        : 'bg-slate-900 hover:bg-slate-800 text-white'
                    }`}
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{presetsDirty ? 'Save Preset Changes' : 'Save Presets'}</span>
                  </button>
                </div>
              )}

              {/* --- SHIFT & OPENING RULES TAB --- */}
              {settingsTab === 'SHIFT_RULES' && (
                <form onSubmit={handleSaveShiftRulesToDb} className="space-y-4 text-xs">
                  <div className="p-3 bg-purple-50/70 border border-purple-200 rounded-2xl">
                    <span className="font-extrabold text-purple-950 block">Venue Shift & Fatigue Guardrails</span>
                    <span className="text-[11px] text-purple-800">
                      Controls weekly shift limits, consecutive working days across week boundaries, turnaround rest, and operating hours.
                    </span>
                  </div>

                  <div className="p-3 bg-white border border-slate-200/80 rounded-xl space-y-3">
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      <div>
                        <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Max Shifts / Wk</label>
                        <select
                          value={shiftRules.maxShiftsPerWeek}
                          onChange={(e) => setShiftRules({ ...shiftRules, maxShiftsPerWeek: Number(e.target.value) })}
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2 font-bold text-slate-900"
                        >
                          <option value={5}>5 Shifts</option>
                          <option value={6}>6 Shifts (Peak)</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Max Consecutive Days</label>
                        <select
                          value={shiftRules.maxConsecutiveDays ?? 6}
                          onChange={(e) => setShiftRules({ ...shiftRules, maxConsecutiveDays: Number(e.target.value) })}
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2 font-bold text-slate-900"
                        >
                          <option value={5}>5 Days Max</option>
                          <option value={6}>6 Days Max</option>
                          <option value={7}>7 Days Max</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Min Rest Gap (h)</label>
                        <input
                          type="number"
                          step="0.5"
                          min="6"
                          max="24"
                          required
                          value={shiftRules.minRestHours}
                          onChange={(e) => setShiftRules({ ...shiftRules, minRestHours: Number(e.target.value) })}
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2 font-bold text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Shortest Shift (h)</label>
                        <input
                          type="number"
                          step="0.5"
                          min="1"
                          max="12"
                          required
                          value={shiftRules.minShiftHours}
                          onChange={(e) => setShiftRules({ ...shiftRules, minShiftHours: Number(e.target.value) })}
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2 font-bold text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Longest Shift (h)</label>
                        <input
                          type="number"
                          step="0.5"
                          min="4"
                          max="16"
                          required
                          value={shiftRules.maxShiftHours}
                          onChange={(e) => setShiftRules({ ...shiftRules, maxShiftHours: Number(e.target.value) })}
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2 font-bold text-slate-900"
                        />
                      </div>
                    </div>

                    <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between gap-2">
                      <div>
                        <span className="font-bold text-slate-900 block">Prefer 2 Consecutive Days Off (Full-Time)</span>
                        <span className="text-[10px] text-slate-500">
                          Groups full-time off days together (e.g. Mon + Tue) instead of splitting them.
                        </span>
                      </div>
                      <input
                        type="checkbox"
                        checked={shiftRules.preferConsecutiveDaysOff !== false}
                        onChange={(e) =>
                          setShiftRules({ ...shiftRules, preferConsecutiveDaysOff: e.target.checked })
                        }
                        className="rounded border-slate-300 text-purple-600"
                      />
                    </div>

                    <div className="pt-2 border-t border-slate-100 space-y-2">
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="font-bold text-slate-900 block">Venue Operating Hours (Open / Close)</span>
                          <span className="text-[10px] text-slate-500">Used for 15-min coverage gap detection & shift bounds.</span>
                        </div>
                        <label className="flex items-center gap-1.5 cursor-pointer font-bold text-[11px] text-slate-800">
                          <input
                            type="checkbox"
                            checked={Boolean(shiftRules.enforceOpeningBounds)}
                            onChange={(e) =>
                              setShiftRules({ ...shiftRules, enforceOpeningBounds: e.target.checked })
                            }
                            className="rounded border-slate-300 text-purple-600"
                          />
                          <span>Enforce Bounds</span>
                        </label>
                      </div>

                      <div className="divide-y divide-slate-100">
                        {['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => {
                          const hrs = shiftRules.openingHours?.[day] || { open: '10:00', close: '00:00' };
                          return (
                            <div key={day} className="py-1.5 flex items-center justify-between gap-2">
                              <span className="w-12 text-[10px] font-black uppercase text-slate-500">{day}</span>
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="time"
                                  value={hrs.open}
                                  onChange={(e) => handleUpdateOpeningHours(day, 'open', e.target.value)}
                                  className="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-[11px] font-bold text-slate-900"
                                />
                                <span className="text-slate-400 font-bold">–</span>
                                <input
                                  type="time"
                                  value={hrs.close}
                                  onChange={(e) => handleUpdateOpeningHours(day, 'close', e.target.value)}
                                  className="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-[11px] font-bold text-slate-900"
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  <button
                    type="submit"
                    className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl transition flex items-center justify-center gap-1.5"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Save Shift Rules</span>
                  </button>
                </form>
              )}

              {settingsTab === 'HOLIDAY_RULES' && (
                <form onSubmit={handleSaveHolidayRulesToDb} className="space-y-3.5 text-xs">
                  <div className="p-3 bg-purple-50/70 border border-purple-200 rounded-2xl">
                    <span className="font-extrabold text-purple-950 block">Venue Holiday Policy</span>
                    <span className="text-[11px] text-purple-800">
                      Calendar turns <strong>Amber</strong> from 1 person off, and turns <strong>Red</strong> at your Max Per Day setting.
                    </span>
                  </div>

                  <div className="p-3 bg-white border border-slate-200/80 rounded-xl space-y-3">
                    <div>
                      <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                        Max Holidays Per Day (Red Threshold)
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="20"
                        required
                        value={holidayRules.maxPerDay}
                        onChange={(e) => setHolidayRules({ ...holidayRules, maxPerDay: Number(e.target.value) })}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2 font-bold text-slate-900"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                          Lead Time: 1–5 Days
                        </label>
                        <input
                          type="number"
                          min="0"
                          max="180"
                          required
                          value={holidayRules.leadTimeShortDays}
                          onChange={(e) => setHolidayRules({ ...holidayRules, leadTimeShortDays: Number(e.target.value) })}
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2 font-bold text-slate-900"
                        />
                      </div>

                      <div>
                        <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                          Lead Time: 1 Week+
                        </label>
                        <input
                          type="number"
                          min="0"
                          max="365"
                          required
                          value={holidayRules.leadTimeLongDays}
                          onChange={(e) => setHolidayRules({ ...holidayRules, leadTimeLongDays: Number(e.target.value) })}
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2 font-bold text-slate-900"
                        />
                      </div>
                    </div>

                    <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between gap-2">
                      <div>
                        <span className="font-bold text-slate-900 block">Consecutive Fridays & Saturdays</span>
                        <span className="text-[10px] text-slate-500">
                          Allow back-to-back standalone weekend requests.
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setHolidayRules({
                            ...holidayRules,
                            allowConsecutiveWeekends: !holidayRules.allowConsecutiveWeekends
                          })
                        }
                        className={`px-3 py-1.5 rounded-lg font-extrabold text-[11px] border shrink-0 ${
                          holidayRules.allowConsecutiveWeekends
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-slate-200 text-slate-800 border-slate-300'
                        }`}
                      >
                        {holidayRules.allowConsecutiveWeekends ? 'ALLOWED' : 'BLOCKED'}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl transition"
                  >
                    Save Holiday Rules
                  </button>
                </form>
              )}

              {settingsTab === 'BREAKS' && (
                <div className="space-y-4 text-xs">
                  <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-2xl flex items-center justify-between gap-2">
                    <div>
                      <span className="font-extrabold text-slate-900 block">Break Deduction Policy</span>
                      <span className="text-[11px] text-slate-500">
                        Unpaid deducts break minutes from hourly staff shifts.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleTogglePaidBreaks}
                      className={`px-3 py-1.5 rounded-xl font-extrabold text-[11px] border shrink-0 ${
                        breakRules.paid
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-amber-50 text-amber-900 border-amber-300'
                      }`}
                    >
                      {breakRules.paid ? 'PAID' : 'UNPAID'}
                    </button>
                  </div>

                  <form onSubmit={handleAddBreakTier} className="p-3 bg-white border border-slate-200 rounded-xl flex items-end gap-2">
                    <div className="flex-1">
                      <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Min Shift Hours</label>
                      <input
                        type="number"
                        step="0.01"
                        min="1"
                        max="24"
                        required
                        value={newBreakMinHours}
                        onChange={(e) => setNewBreakMinHours(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl p-1.5 font-bold"
                      />
                    </div>
                    <div className="flex-1">
                      <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Break Mins</label>
                      <input
                        type="number"
                        min="5"
                        max="120"
                        required
                        value={newBreakMinutes}
                        onChange={(e) => setNewBreakMinutes(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl p-1.5 font-bold"
                      />
                    </div>
                    <button type="submit" className="px-3.5 py-2 bg-slate-900 text-white font-bold rounded-xl">
                      Add
                    </button>
                  </form>

                  {(breakRules.tiers || []).length === 0 ? (
                    <div className="py-8 text-center text-slate-400 border border-dashed border-slate-200 rounded-xl">
                      No break rules configured yet.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {(breakRules.tiers || []).map((tier, idx) => (
                        <div key={idx} className="p-2.5 bg-white border border-slate-200/80 rounded-xl flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <Coffee className="w-3.5 h-3.5 text-amber-600" />
                            <span className="font-extrabold text-slate-900">{tier.minHours}+ hrs</span>
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-50 text-amber-900">
                              {tier.breakMinutes}m
                            </span>
                          </div>
                          <button onClick={() => handleRemoveBreakTier(idx)} className="p-1 text-slate-400 hover:text-rose-600">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {settingsTab === 'BENCHMARKS' && (
                <div className="space-y-4 text-xs">
                  <div className="p-3 bg-purple-50/60 border border-purple-200 rounded-xl flex items-center justify-between gap-2">
                    <div>
                      <span className="font-extrabold text-purple-950 block">Venue Target Loaded Labour %</span>
                      <span className="text-[11px] text-purple-800">
                        Sets the green/red ceiling across KPI cards, daily pills, and AI draft checks.
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <input
                        type="number"
                        step="0.5"
                        min="5"
                        max="80"
                        value={targetLabourPct}
                        onChange={(e) => setTargetLabourPct(Number(e.target.value))}
                        className="w-20 text-right bg-white border border-purple-300 rounded-xl p-2 font-black text-purple-950"
                      />
                      <span className="font-extrabold text-purple-900">%</span>
                    </div>
                  </div>

                  <div>
                    <span className="text-[10px] font-bold text-slate-500 uppercase block mb-2">Daily Hours & Headcount Targets</span>
                    <div className="grid grid-cols-7 gap-1 mb-3">
                      {['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map(day => (
                        <div key={day} className="p-1.5 bg-slate-50 border border-slate-200/80 rounded-xl text-center">
                          <span className="text-[9px] font-black uppercase text-slate-500 block mb-1">{day}</span>
                          <div className="mb-1">
                            <label className="text-[8px] text-slate-400 block">Hrs</label>
                            <input
                              type="number"
                              value={benchmarks.hours[day] ?? 0}
                              onChange={(e) => handleBenchmarkHourChange(day, e.target.value)}
                              className="w-full text-center bg-white border border-slate-200 rounded p-0.5 text-[11px] font-bold"
                            />
                          </div>
                          <div>
                            <label className="text-[8px] text-slate-400 block">Staff</label>
                            <input
                              type="number"
                              value={benchmarks.staffCount[day] ?? 0}
                              onChange={(e) => handleBenchmarkStaffChange(day, e.target.value)}
                              className="w-full text-center bg-white border border-slate-200 rounded p-0.5 text-[11px] font-bold"
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-xl space-y-2.5">
                    <span className="text-[10px] font-bold text-slate-600 uppercase block">
                      UK Payroll Rates & National Living Wage Floor
                    </span>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      <div>
                        <label className="text-[9px] font-bold text-slate-400 uppercase block mb-0.5">NLW Floor (£/hr)</label>
                        <input
                          type="number"
                          step="0.01"
                          value={payrollRates.nlwRate}
                          onChange={(e) => setPayrollRates({ ...payrollRates, nlwRate: Number(e.target.value) })}
                          className="w-full bg-white border border-slate-200 rounded-lg p-1.5 font-bold"
                        />
                      </div>
                      <div>
                        <label className="text-[9px] font-bold text-slate-400 uppercase block mb-0.5">ER NI Rate (%)</label>
                        <input
                          type="number"
                          step="0.1"
                          value={payrollRates.erNiRate}
                          onChange={(e) => setPayrollRates({ ...payrollRates, erNiRate: Number(e.target.value) })}
                          className="w-full bg-white border border-slate-200 rounded-lg p-1.5 font-bold"
                        />
                      </div>
                      <div>
                        <label className="text-[9px] font-bold text-slate-400 uppercase block mb-0.5">NI Wkly Threshold (£)</label>
                        <input
                          type="number"
                          step="1"
                          value={payrollRates.erNiWeeklyThreshold}
                          onChange={(e) => setPayrollRates({ ...payrollRates, erNiWeeklyThreshold: Number(e.target.value) })}
                          className="w-full bg-white border border-slate-200 rounded-lg p-1.5 font-bold"
                        />
                      </div>
                      <div>
                        <label className="text-[9px] font-bold text-slate-400 uppercase block mb-0.5">Pension (%)</label>
                        <input
                          type="number"
                          step="0.1"
                          value={payrollRates.pensionRate}
                          onChange={(e) => setPayrollRates({ ...payrollRates, pensionRate: Number(e.target.value) })}
                          className="w-full bg-white border border-slate-200 rounded-lg p-1.5 font-bold"
                        />
                      </div>
                      <div>
                        <label className="text-[9px] font-bold text-slate-400 uppercase block mb-0.5">Hol Accrual (%)</label>
                        <input
                          type="number"
                          step="0.01"
                          value={payrollRates.holidayAccrualRate}
                          onChange={(e) => setPayrollRates({ ...payrollRates, holidayAccrualRate: Number(e.target.value) })}
                          className="w-full bg-white border border-slate-200 rounded-lg p-1.5 font-bold"
                        />
                      </div>
                    </div>
                  </div>

                  <button
                    onClick={handleSaveBenchmarksToDb}
                    className="w-full py-2.5 bg-slate-900 text-white font-bold rounded-xl hover:bg-slate-800 transition"
                  >
                    Save Targets, Labour % & Rates
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* --- EDIT STAFF MODAL --- */}
      {editingStaffMember && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-md p-5 sm:p-6 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-400">Edit Staff</span>
                <h3 className="font-extrabold text-slate-900 text-base">{editingStaffMember.name}</h3>
              </div>
              <button onClick={() => setEditingStaffMember(null)} className="p-1 rounded-lg hover:bg-slate-100 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditStaff} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Name</label>
                  <input
                    type="text"
                    required
                    value={editStaffName}
                    onChange={(e) => setEditStaffName(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2 font-bold"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">New PIN (Opt)</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    placeholder="••••"
                    value={editStaffPin}
                    onChange={(e) => setEditStaffPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2 font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">PIN Role</label>
                  <select
                    value={editStaffRole}
                    onChange={(e) => setEditStaffRole(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2 font-bold"
                  >
                    <option value="user">User</option>
                    <option value="admin">Admin</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Experience</label>
                  <select
                    value={editStaffSkillTier}
                    onChange={(e) => setEditStaffSkillTier(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2 font-bold"
                  >
                    <option value="senior">Senior</option>
                    <option value="standard">Standard</option>
                    <option value="trainee">Trainee</option>
                  </select>
                </div>
              </div>

              <div className="p-2 bg-slate-50 border border-slate-200 rounded-xl flex flex-wrap items-center justify-between gap-2">
                {!editingStaffMember.is_cover_only && (
                  <label className="flex items-center gap-2 cursor-pointer font-bold text-xs text-slate-800">
                    <input
                      type="checkbox"
                      checked={editStaffIsSalaried}
                      onChange={(e) => setEditStaffIsSalaried(e.target.checked)}
                      className="rounded border-slate-300 text-purple-600"
                    />
                    <span>Salaried</span>
                  </label>
                )}

                <label className="flex items-center gap-1.5 cursor-pointer font-bold text-xs text-amber-900">
                  <input
                    type="checkbox"
                    checked={editStaffIsKeyholder}
                    onChange={(e) => setEditStaffIsKeyholder(e.target.checked)}
                    className="rounded border-slate-300 text-amber-600"
                  />
                  <KeyRound className="w-3.5 h-3.5 text-amber-600" />
                  <span>Keyholder / Supervisor</span>
                </label>
              </div>

              {categories.length > 0 && (
                <div className="p-2 bg-slate-50 border border-slate-200 rounded-xl">
                  <span className="text-[10px] font-bold text-slate-400 uppercase block mb-1">
                    Qualified Shift Categories (Leave unticked = Any)
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {categories.map((cat) => {
                      const active = editStaffQualifiedCategories.includes(cat.id);
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => toggleEditStaffQualCategory(cat.id)}
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition ${
                            active
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-600 border-slate-200'
                          }`}
                        >
                          {cat.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {!editingStaffMember.is_cover_only && editStaffIsSalaried ? (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Salary (£/yr)</label>
                    <input
                      type="number"
                      required
                      value={editStaffSalary}
                      onChange={(e) => setEditStaffSalary(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2 font-bold"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Contract Hrs</label>
                    <input
                      type="number"
                      required
                      value={editStaffContractHours}
                      onChange={(e) => setEditStaffContractHours(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2 font-bold"
                    />
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Rate (£/hr)</label>
                    <input
                      type="number"
                      step="0.05"
                      required
                      value={editStaffRate}
                      onChange={(e) => setEditStaffRate(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2 font-bold"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Target Hrs</label>
                    <input
                      type="number"
                      value={editStaffTargetHours}
                      onChange={(e) => setEditStaffTargetHours(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2 font-bold"
                    />
                  </div>
                </div>
              )}

              {!editingStaffMember.is_cover_only && (
                <div className="p-2 bg-purple-50/40 border border-purple-200/80 rounded-xl">
                  <label className="text-[10px] font-bold text-purple-950 uppercase block mb-1">
                    On-Cost Rule
                  </label>
                  <div className="flex gap-2">
                    <select
                      value={editStaffOnCostPreset}
                      onChange={(e) => setEditStaffOnCostPreset(e.target.value)}
                      className="flex-1 bg-white border border-slate-200 rounded-xl p-1.5 font-bold text-slate-800"
                    >
                      {ON_COST_PRESETS.map(p => (
                        <option key={p.id} value={p.id}>{p.label}</option>
                      ))}
                    </select>
                    {editStaffOnCostPreset === 'CUSTOM' && (
                      <input
                        type="number"
                        step="0.1"
                        required
                        value={editStaffCustomOnCost}
                        onChange={(e) => setEditStaffCustomOnCost(e.target.value)}
                        className="w-20 bg-white border border-slate-200 rounded-xl p-1.5 font-bold"
                      />
                    )}
                  </div>
                </div>
              )}

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingStaffMember(null)}
                  className="flex-1 py-2.5 bg-slate-100 font-bold text-slate-700 rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-slate-900 font-bold text-white rounded-xl"
                >
                  Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- HOLIDAY DESK POPUP --- */}
      {showGmPortal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-xl p-5 sm:p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-purple-600 text-white flex items-center justify-center font-bold">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-extrabold text-slate-900 text-sm">Holiday Desk</h2>
                  <p className="text-[10px] text-slate-400 font-medium">Tap any request to jump to its week</p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={handleCopyStaffHolidayLink}
                  className="px-2.5 py-1.5 bg-purple-50 hover:bg-purple-100 text-purple-900 border border-purple-200 rounded-xl text-[11px] font-bold flex items-center gap-1"
                >
                  {copiedStaffLink ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedStaffLink ? 'Copied' : 'Copy Link'}</span>
                </button>
                <button onClick={() => setShowGmPortal(false)} className="p-1 rounded-lg hover:bg-slate-100 text-slate-400">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl mb-3 text-xs font-bold">
              <button
                onClick={() => setGmPortalTab('QUEUE')}
                className={`py-1.5 rounded-lg flex items-center justify-center gap-1.5 ${
                  gmPortalTab === 'QUEUE' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
                }`}
              >
                <ClipboardList className="w-3.5 h-3.5" />
                <span>Queue ({holidayRequests.length})</span>
              </button>
              <button
                onClick={() => setGmPortalTab('ACTIVITY')}
                className={`py-1.5 rounded-lg flex items-center justify-center gap-1.5 ${
                  gmPortalTab === 'ACTIVITY' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
                }`}
              >
                <Bell className="w-3.5 h-3.5 text-purple-600" />
                <span>Log ({activityLogs.length})</span>
              </button>
            </div>

            {gmPortalTab === 'QUEUE' ? (
              <div>
                <div className="flex flex-wrap items-center justify-between gap-1.5 mb-3 text-xs">
                  <div className="flex items-center gap-1 font-bold">
                    {['ALL', 'PENDING', 'APPROVED'].map(f => (
                      <button
                        key={f}
                        onClick={() => setGmFilter(f)}
                        className={`px-2 py-1 rounded-lg text-[10px] ${
                          gmFilter === f ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg text-[10px] font-bold text-slate-600">
                    <button
                      onClick={() => setGmSortBy('SUBMISSION')}
                      className={`px-2 py-0.5 rounded-md ${
                        gmSortBy === 'SUBMISSION' ? 'bg-white text-slate-900' : ''
                      }`}
                    >
                      Submitted
                    </button>
                    <button
                      onClick={() => setGmSortBy('HOLIDAY_DATE')}
                      className={`px-2 py-0.5 rounded-md ${
                        gmSortBy === 'HOLIDAY_DATE' ? 'bg-white text-slate-900' : ''
                      }`}
                    >
                      Date
                    </button>
                  </div>
                </div>

                <div className="space-y-2 max-h-[360px] overflow-y-auto pr-1">
                  {sortedAndFilteredRequests.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-400">No requests here.</div>
                  ) : (
                    sortedAndFilteredRequests.map(req => (
                      <div
                        key={req.id}
                        onClick={() => handleJumpToHolidayWeek(req.start_date)}
                        className="p-3 bg-slate-50 border border-slate-200/80 rounded-2xl flex flex-col gap-1.5 text-xs hover:border-purple-300 cursor-pointer"
                      >
                        <div className="flex items-start justify-between">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-black text-slate-900">{req.staff_name}</span>
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-purple-50 text-purple-700">
                                {req.total_days}d
                              </span>
                            </div>
                            <div className="text-slate-700 text-xs mt-0.5">
                              {formatRange(req.start_date, req.end_date)}
                            </div>
                          </div>
                          <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full ${
                            req.status === 'approved' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                          }`}>
                            {req.status}
                          </span>
                        </div>

                        {req.notes && (
                          <div className="text-[11px] text-slate-600 bg-white p-2 rounded-xl border border-slate-100 italic">
                            "{req.notes}"
                          </div>
                        )}

                        {req.status === 'pending' && (
                          <div className="flex items-center gap-2 pt-1 border-t border-slate-200/60" onClick={(e) => e.stopPropagation()}>
                            <button
                              onClick={() => updateHolidayStatus(req.id, 'approved')}
                              className="flex-1 py-1.5 bg-emerald-600 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-1"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                            </button>
                            <button
                              onClick={() => updateHolidayStatus(req.id, 'rejected')}
                              className="flex-1 py-1.5 bg-white border border-rose-200 text-rose-700 rounded-xl font-bold text-xs flex items-center justify-center gap-1"
                            >
                              <XCircle className="w-3.5 h-3.5" /> Decline
                            </button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
                {activityLogs.map(log => (
                  <div key={log.id} className="p-2.5 bg-slate-50 border border-slate-200/70 rounded-xl text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-extrabold text-slate-900">{log.staff_name}</span>
                      <span className="text-[10px] text-slate-400">
                        {new Date(log.created_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 mt-0.5">{log.details}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* --- BLACKOUT DATE LOCKER MODAL --- */}
      {showDateLocker && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-md p-5 sm:p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center font-bold">
                  <CalendarX2 className="w-5 h-5 text-amber-400" />
                </div>
                <div>
                  <h2 className="font-extrabold text-slate-900 text-sm">Lock Dates</h2>
                  <p className="text-[10px] text-slate-400">Block holiday requests on specific dates</p>
                </div>
              </div>
              <button onClick={() => setShowDateLocker(false)} className="p-1 rounded-lg hover:bg-slate-100 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={addLockedDate} className="space-y-3 mb-4 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Date</label>
                  <input
                    type="date"
                    required
                    value={newLockDate}
                    onChange={(e) => setNewLockDate(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2 font-bold"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Reason</label>
                  <input
                    type="text"
                    required
                    value={newLockReason}
                    onChange={(e) => setNewLockReason(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2 font-semibold"
                  />
                </div>
              </div>

              <button type="submit" className="w-full py-2 bg-slate-900 text-white font-bold rounded-xl flex items-center justify-center gap-1.5">
                <Lock className="w-3.5 h-3.5" />
                <span>Lock Date</span>
              </button>
            </form>

            <div className="space-y-1.5 max-h-44 overflow-y-auto">
              {lockedDates.map(l => (
                <div key={l.date} className="p-2 bg-slate-50 border border-slate-200/80 rounded-xl flex items-center justify-between text-xs">
                  <div>
                    <span className="font-extrabold text-slate-900">{formatFriendlyDate(l.date, true)}</span>
                    <span className="text-[10px] text-slate-500 ml-2">({l.reason})</span>
                  </div>
                  <button onClick={() => removeLockedDate(l.date)} className="p-1 text-slate-400 hover:text-rose-600">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* --- SHIFT SELECTOR WITH QUICK COVER FINDER & 15-MIN / AM-PM PAD --- */}
      {activeCell && !isPublished && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg p-4 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-2.5 border-b border-slate-100 mb-3">
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-400">Shift Selector</span>
                <div className="font-extrabold text-slate-900 text-sm">
                  {staff.find(s => s.id === activeCell.staffId)?.name} • {activeCell.dayKey.toUpperCase()}
                </div>
              </div>
              <button onClick={() => setActiveCell(null)} className="p-1 rounded-lg hover:bg-slate-100 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mb-3">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1.5">
                Quick Status
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                <button
                  type="button"
                  onClick={() => updateShift(activeCell.staffId, activeCell.dayKey, { label: 'Set OFF', isOff: true })}
                  className="p-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 font-bold text-xs text-center transition"
                >
                  Set OFF
                </button>
                <button
                  type="button"
                  onClick={() => updateShift(activeCell.staffId, activeCell.dayKey, { label: 'Paid Holiday', isPaidHoliday: true })}
                  className="p-2 rounded-lg border border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-900 font-bold text-xs flex items-center justify-center gap-1 transition"
                >
                  <Umbrella className="w-3 h-3 text-sky-600 shrink-0" />
                  <span>Paid Holiday</span>
                </button>
                <button
                  type="button"
                  onClick={() => updateShift(activeCell.staffId, activeCell.dayKey, { label: 'Unpaid Leave', isUnpaidLeave: true })}
                  className="p-2 rounded-lg border border-slate-300 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs text-center transition"
                >
                  Unpaid Leave
                </button>
                <button
                  type="button"
                  onClick={() => updateShift(activeCell.staffId, activeCell.dayKey, { label: 'SSP 🤒', isSsp: true })}
                  className="p-2 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-900 font-bold text-xs text-center transition"
                >
                  SSP 🤒
                </button>
              </div>
            </div>

            {activeCellPresets.length > 0 && (
              <div className="mb-3">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  {activeCell.dayKey.toUpperCase()} Presets
                </span>
                <div className="grid grid-cols-2 gap-1.5 mt-1.5">
                  {activeCellPresets.map((preset, idx) => {
                    const cat = getCategoryConfig(preset.categoryId);
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => updateShift(activeCell.staffId, activeCell.dayKey, preset)}
                        className="p-2 rounded-lg border border-slate-200 text-slate-700 font-semibold hover:border-blue-300 text-left text-xs flex items-center gap-1.5 truncate"
                      >
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: cat.color }} />
                        <span className="truncate">{preset.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="pt-3 border-t border-slate-100 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  15-Min Shift Pad (1–12 + AM/PM)
                </span>
                <select
                  value={customCategory}
                  onChange={(e) => setCustomCategory(e.target.value)}
                  className="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-800"
                >
                  <option value="DEFAULT">Default (Pale Blue)</option>
                  {categories.map(c => (
                    <option key={c.id} value={c.id}>{c.label}</option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <QuickTimePad label="Start" value24={customStart} onChange24={setCustomStart} />
                <QuickTimePad label="End" value24={customEnd} onChange24={setCustomEnd} />
              </div>

              <button onClick={applyCustomShift} className="w-full py-2 bg-slate-900 text-white rounded-lg font-bold text-xs hover:bg-slate-800 transition">
                Apply Shift ({format12Hour(customStart)} – {format12Hour(customEnd)})
              </button>
            </div>

            {/* One-Tap Sick-Call Cover Finder */}
            {coverCandidatesForActiveCell.length > 0 && (
              <div className="mt-3 pt-3 border-t border-slate-100">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1 mb-1.5">
                  <UserCheck className="w-3 h-3 text-emerald-600" />
                  <span>Quick Cover Available ({format12Hour(coverCandidatesForActiveCell[0].shiftToCover.start)}–{format12Hour(coverCandidatesForActiveCell[0].shiftToCover.end)})</span>
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {coverCandidatesForActiveCell.slice(0, 6).map((cand) => (
                    <button
                      key={cand.member.id}
                      type="button"
                      onClick={() => handleAssignCoverForActiveCell(cand)}
                      className="px-2.5 py-1 rounded-lg border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-100 text-emerald-950 font-bold text-[11px] flex items-center gap-1 transition"
                    >
                      <span>{cand.member.name}</span>
                      {cand.member.is_cover_only && (
                        <span className="text-[9px] font-black uppercase px-1 rounded bg-sky-100 text-sky-800">
                          Pool
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* --- AI ROTA HELPER DRAWER --- */}
      <RotaAiAssistant
        isOpen={showAiHelper}
        onClose={() => setShowAiHelper(false)}
        venueId={venueId}
        currentViewWeek={currentViewWeek}
        activeMode={activeMode}
        isPublished={isPublished}
        staff={staff}
        categories={categories}
        presetsByDay={presetsByDay}
        grossSales={grossSales}
        targetLabourPct={targetLabourPct}
        shiftRules={shiftRules}
        holidayRequests={holidayRequests}
        lockedDates={lockedDates}
        onUpdateSales={updateDailySales}
        onApplyDraftRota={handleApplyAiDraft}
      />
    </div>
  );
}