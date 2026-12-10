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
  Columns3
} from 'lucide-react';
import jsPDF from 'jspdf';
import { supabase } from './supabase';
import AuthPortal from './AuthPortal';

const WORKSPACE_DEFAULT_ON_COST = 28.4;
const UK_ER_NI_RATE = 0.15;
const UK_ER_NI_WEEKLY_THRESHOLD = 96.0;
const UK_PENSION_RATE = 0.03;
const UK_HOLIDAY_ACCRUAL_RATE = 0.1207;

const ON_COST_PRESETS = [
  { id: 'DEFAULT', label: 'Role Default (Auto NI, Pension & Holiday)', pct: null, isDefault: true },
  { id: 'UNDER_21', label: 'Under 21 / Apprentice — Holiday only (12.1%)', pct: 12.1 },
  { id: 'PENSION_OPT_OUT', label: 'Adult, Pension Opt-Out (25%)', pct: 25.0 },
  { id: 'EMP_ALLOWANCE', label: 'Employment Allowance Active (14%)', pct: 14.0 },
  { id: 'CUSTOM', label: 'Custom Total On-Cost %', pct: null }
];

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

const DEFAULT_BENCHMARKS = {
  hours: { mon: 9, tue: 9, wed: 17, thu: 26, fri: 27, sat: 34, sun: 18 },
  staffCount: { mon: 1, tue: 1, wed: 2, thu: 3, fri: 3, sat: 4, sun: 2 }
};

const DEFAULT_BREAK_RULES = {
  paid: false,
  tiers: [
    { minHours: 6, breakMinutes: 20 },
    { minHours: 12.01, breakMinutes: 45 }
  ]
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
  const [y, m, d] = dateStr.split('-').map(Number);
  const dateObj = new Date(y, m - 1, d);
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
  const target = new Date(dateObj.valueOf());
  const dayNr = (dateObj.getDay() + 6) % 7;
  target.setDate(target.getDate() - dayNr + 3);
  const firstThursday = target.valueOf();
  target.setMonth(0, 1);
  if (target.getDay() !== 4) target.setMonth(0, 1 + ((4 - target.getDay()) + 7) % 7);
  const weekNum = 1 + Math.ceil((firstThursday - target) / 604800000);
  const year = new Date(firstThursday).getFullYear();

  const monDate = new Date(dateObj);
  const day = monDate.getDay();
  const diff = monDate.getDate() - day + (day === 0 ? -6 : 1);
  monDate.setDate(diff);

  const daysArray = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((key, index) => {
    const d = new Date(monDate);
    d.setDate(monDate.getDate() + index);
    const dateFormatted = d.toISOString().split('T')[0];
    return {
      key,
      label: key.toUpperCase(),
      date: String(d.getDate()).padStart(2, '0'),
      month: d.toLocaleString('en-GB', { month: 'short' }),
      isoDate: dateFormatted,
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

const getShiftHoursBreakdown = (shift, breakRules = DEFAULT_BREAK_RULES, isSalaried = false) => {
  if (!shift || shift.isOff || shift.isHoliday || shift.isPaidHoliday || !shift.start || !shift.end) {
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

function computeMemberPayroll(member, workedHours) {
  const effectiveRate = member.isSalaried && member.contractHours > 0
    ? member.annualSalary / (52 * member.contractHours)
    : Number(member.rate) || 0;

  const gross = workedHours * effectiveRate;
  const hasCustomOverride = member.onCostPct !== null && member.onCostPct !== undefined && member.onCostPct !== '';

  let ni = 0;
  let pension = 0;
  let holiday = 0;
  let basisLabel = 'Default';

  if (member.isCoverOnly) {
    ni = gross > UK_ER_NI_WEEKLY_THRESHOLD ? (gross - UK_ER_NI_WEEKLY_THRESHOLD) * UK_ER_NI_RATE : 0;
    pension = 0;
    holiday = 0;
    basisLabel = gross > UK_ER_NI_WEEKLY_THRESHOLD ? 'Cover (NI above £96)' : 'Cover (Under NI)';
  } else if (member.isSalaried) {
    if (hasCustomOverride) {
      const overridePct = Number(member.onCostPct);
      const totalCustom = gross * (overridePct / 100);
      pension = gross * UK_PENSION_RATE;
      ni = Math.max(0, totalCustom - pension);
      holiday = 0;
      basisLabel = `Salary (${overridePct.toFixed(1)}%)`;
    } else {
      ni = gross > UK_ER_NI_WEEKLY_THRESHOLD ? (gross - UK_ER_NI_WEEKLY_THRESHOLD) * UK_ER_NI_RATE : 0;
      pension = gross * UK_PENSION_RATE;
      holiday = 0;
      basisLabel = 'Salary (No Hol)';
    }
  } else {
    if (hasCustomOverride) {
      const overridePct = Number(member.onCostPct);
      if (Math.abs(overridePct - 12.1) < 0.05) {
        holiday = gross * UK_HOLIDAY_ACCRUAL_RATE;
        ni = 0;
        pension = 0;
        basisLabel = 'U21 / Holiday Only';
      } else if (Math.abs(overridePct - 25.0) < 0.05) {
        holiday = gross * UK_HOLIDAY_ACCRUAL_RATE;
        ni = gross * 0.1293;
        pension = 0;
        basisLabel = 'Opt-Out (25%)';
      } else if (Math.abs(overridePct - 14.0) < 0.05) {
        holiday = gross * UK_HOLIDAY_ACCRUAL_RATE;
        pension = gross * 0.0193;
        ni = 0;
        basisLabel = 'Emp Allow (14%)';
      } else {
        const totalCustom = gross * (overridePct / 100);
        holiday = Math.min(totalCustom, gross * UK_HOLIDAY_ACCRUAL_RATE);
        const rem = Math.max(0, totalCustom - holiday);
        pension = Math.min(rem, gross * UK_PENSION_RATE);
        ni = Math.max(0, rem - pension);
        basisLabel = `Custom (${overridePct.toFixed(1)}%)`;
      }
    } else {
      ni = gross * 0.133;
      pension = gross * 0.030;
      holiday = gross * 0.121;
      basisLabel = 'Default (28.4%)';
    }
  }

  const onCostAmount = ni + pension + holiday;
  const totalCost = gross + onCostAmount;
  const effectiveOnCostPct = gross > 0 ? (onCostAmount / gross) * 100 : 0;

  return {
    effectiveRate,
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

  const now = useMemo(() => new Date(), []);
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
  const [subAccounts, setSubAccounts] = useState([]);
  const [categories, setCategories] = useState(BLANK_CATEGORIES);
  const [presetsByDay, setPresetsByDay] = useState(BLANK_PRESETS_BY_DAY);
  const [shiftDisplayMode, setShiftDisplayMode] = useState('TIME');
  const [benchmarks, setBenchmarks] = useState(DEFAULT_BENCHMARKS);
  const [breakRules, setBreakRules] = useState(DEFAULT_BREAK_RULES);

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

  const [showPdfModal, setShowPdfModal] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  const [showSettings, setShowSettings] = useState(false);
  const [settingsTab, setSettingsTab] = useState('STAFF');
  const [showGmPortal, setShowGmPortal] = useState(false);
  const [gmPortalTab, setGmPortalTab] = useState('QUEUE');
  const [gmSortBy, setGmSortBy] = useState('SUBMISSION');
  const [gmFilter, setGmFilter] = useState('ALL');
  const [copiedStaffLink, setCopiedStaffLink] = useState(false);
  const [copiedSubLink, setCopiedSubLink] = useState(false);

  const [showDateLocker, setShowDateLocker] = useState(false);
  const [newLockDate, setNewLockDate] = useState('');
  const [newLockReason, setNewLockReason] = useState('Blackout / Event');

  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffPhone, setNewStaffPhone] = useState('');
  const [newStaffEmail, setNewStaffEmail] = useState('');
  const [newStaffRate, setNewStaffRate] = useState('13.00');
  const [newStaffTargetHours, setNewStaffTargetHours] = useState('35');
  const [newStaffIsSalaried, setNewStaffIsSalaried] = useState(false);
  const [newStaffSalary, setNewStaffSalary] = useState('34000');
  const [newStaffContractHours, setNewStaffContractHours] = useState('45');
  const [newStaffIsCoverOnly, setNewStaffIsCoverOnly] = useState(false);
  const [newStaffOnCostPreset, setNewStaffOnCostPreset] = useState('DEFAULT');
  const [newStaffCustomOnCost, setNewStaffCustomOnCost] = useState('28.4');

  const [newSubName, setNewSubName] = useState('');
  const [newSubUsername, setNewSubUsername] = useState('');
  const [newSubPasscode, setNewSubPasscode] = useState('');

  const [editingStaffMember, setEditingStaffMember] = useState(null);
  const [editStaffName, setEditStaffName] = useState('');
  const [editStaffPhone, setEditStaffPhone] = useState('');
  const [editStaffEmail, setEditStaffEmail] = useState('');
  const [editStaffIsSalaried, setEditStaffIsSalaried] = useState(false);
  const [editStaffSalary, setEditStaffSalary] = useState('34000');
  const [editStaffContractHours, setEditStaffContractHours] = useState('45');
  const [editStaffRate, setEditStaffRate] = useState('13.00');
  const [editStaffTargetHours, setEditStaffTargetHours] = useState('35');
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
  const [editCategoryColor, setEditCategoryColor] = useState('#8B5CF6');
  const [newCatLabel, setNewCatLabel] = useState('');
  const [newCatColor, setNewCatColor] = useState('#8B5CF6');

  const venueId = activeVenue?.id || '';
  const configRecordId = `${venueId}_config`;
  const isPublished = draftStatus === 'published';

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
        isoDate: dt.toISOString().split('T')[0],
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

  const handleCopySubAccountLink = () => {
    const link = `${window.location.origin}/subaccount`;
    navigator.clipboard.writeText(link);
    setCopiedSubLink(true);
    setTimeout(() => setCopiedSubLink(false), 2500);
  };

  const fetchVenueStaffAndConfig = async () => {
    if (!supabase || !activeVenue) return;

    const { data: staffData } = await supabase
      .from('venue_staff')
      .select('*')
      .eq('venue_id', venueId)
      .order('display_order', { ascending: true });

    if (staffData) {
      setVenueStaffList(staffData);
    }

    const { data: subData } = await supabase
      .from('venue_sub_accounts')
      .select('*')
      .eq('venue_id', venueId)
      .order('created_at', { ascending: false });

    if (subData) {
      setSubAccounts(subData);
    }

    const { data: configData } = await supabase
      .from('venue_settings')
      .select('*')
      .eq('id', configRecordId)
      .maybeSingle();

    if (configData) {
      setPresetsByDay(configData.presets_by_day || BLANK_PRESETS_BY_DAY);
      setCategories(configData.shift_categories || BLANK_CATEGORIES);
      if (configData.shift_display_mode) setShiftDisplayMode(configData.shift_display_mode);
      if (configData.break_rules) setBreakRules(configData.break_rules);
      if (configData.standard_daily_hours && configData.standard_staff_count) {
        setBenchmarks({
          hours: configData.standard_daily_hours,
          staffCount: configData.standard_staff_count
        });
      }
    }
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
      .on('postgres_changes', { event: '*', schema: 'public', table: 'venue_staff' }, () => fetchVenueStaffAndConfig())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'venue_settings' }, () => fetchVenueStaffAndConfig())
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
          isCoverOnly: member.is_cover_only || false,
          availability: member.availability || { mon: 'FULL', tue: 'FULL', wed: 'FULL', thu: 'FULL', fri: 'FULL', sat: 'FULL', sun: 'FULL' },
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
    if (mode === 'ACTUAL') {
      setActiveDate(now);
      setPickerMonthDate(now);
      setActiveMode('ACTUAL');
    } else {
      const d = new Date();
      d.setDate(d.getDate() + 7);
      setActiveDate(d);
      setPickerMonthDate(d);
      setActiveMode('PROJECTED');
    }
  };

  const navigateWeek = (direction) => {
    const next = new Date(activeDate);
    next.setDate(next.getDate() + direction * 7);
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
    const target = new Date(startDateStr);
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
        if (!holiday && s && !s.isOff && !s.isPaidHoliday) {
          paidHours += breakdown.paidHours;
          rawHoursTotal += breakdown.rawHours;
          shiftsCount++;
        }
      });

      paidHours = Math.round(paidHours * 100) / 100;
      const payroll = computeMemberPayroll(member, paidHours);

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
    const breakEvenNetSales = totalEmployerCost > 0 ? totalEmployerCost / 0.30 : 0;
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
        if (!holiday && s && !s.isOff && !s.isPaidHoliday) {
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
    };
  }, [staff, grossSales, currentViewWeek, holidayRequests, benchmarks, breakRules]);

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
        if (!holiday && sh && !sh.isOff && !sh.isPaidHoliday) {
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

      const payroll = computeMemberPayroll(mergedMember, pHrs);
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
  }, [projectedComparisonData, currentViewWeek, holidayRequests, venueStaffList, breakRules]);

  const updateShift = (staffId, dayKey, shiftData) => {
    if (isPublished) return;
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
    persistChanges(updated, grossSales, draftStatus);
    setActiveCell(null);
  };

  const applyCustomShift = () => {
    if (!activeCell || isPublished) return;
    updateShift(activeCell.staffId, activeCell.dayKey, {
      start: customStart,
      end: customEnd,
      categoryId: customCategory || categories[0]?.id || 'SHIFT'
    });
  };

  const getCategoryConfig = (catId) => {
    return categories.find(c => c.id === catId) || { id: 'DEFAULT', label: 'Shift', color: '#8B5CF6', bg: '#F5F3FF', text: '#4C1D95' };
  };

  const getShiftCardDisplayText = (shift) => {
    if (!shift) return '';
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
      availability: coverMember.availability || { mon: 'FULL', tue: 'FULL', wed: 'FULL', thu: 'FULL', fri: 'FULL', sat: 'FULL', sun: 'FULL' },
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

  const handleExportPdf = (type) => {
    setIsExportingPdf(true);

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

      const hexToRgb = (hex) => {
        const clean = (hex || '#8B5CF6').replace('#', '');
        const bigint = parseInt(clean, 16);
        return [(bigint >> 16) & 255, (bigint >> 8) & 255, bigint & 255];
      };

      const weekRangeStr = `${currentViewWeek.daysArray[0].date} ${currentViewWeek.daysArray[0].month} – ${currentViewWeek.daysArray[6].date} ${currentViewWeek.daysArray[6].month} ${currentViewWeek.year}`;
      const vNameUpper = (activeVenue?.venue_name || 'VENUE').toUpperCase();

      pdf.setFillColor(15, 23, 42);
      pdf.roundedRect(margin, margin, contentWidth, 16, 2, 2, 'F');

      pdf.setTextColor(255, 255, 255);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(13);
      pdf.text(`${vNameUpper}  |  ${currentViewWeek.weekId} (${activeMode})`, margin + 5, margin + 7);

      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8.5);
      pdf.setTextColor(203, 213, 225);
      pdf.text(
        type === 'STAFF'
          ? `Staff Floor Schedule  •  ${weekRangeStr}`
          : type === 'VARIANCE_REPORT'
          ? `Actual Financial Breakdown & Projected Comparison (Page 1 of 2)  •  ${weekRangeStr}`
          : `Complete Commercial Rota & Itemized Payroll Breakdown  •  ${weekRangeStr}`,
        margin + 5,
        margin + 12.5
      );

      let curY = margin + 21;
      const staffColW = 35;
      const dayColW = (contentWidth - staffColW) / 7;
      const headerH = 10;
      const rowH = 12.5;

      pdf.setFillColor(241, 245, 249);
      pdf.setDrawColor(203, 213, 225);
      pdf.rect(margin, curY, contentWidth, headerH, 'FD');

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8);
      pdf.setTextColor(71, 85, 105);
      pdf.text('TEAM MEMBER', margin + 3, curY + 6.5);

      currentViewWeek.daysArray.forEach((day, idx) => {
        const x = margin + staffColW + idx * dayColW;
        pdf.line(x, curY, x, curY + headerH);
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(7.5);
        pdf.setTextColor(100, 116, 139);
        pdf.text(day.label, x + 3, curY + 4.2);

        pdf.setFontSize(8.5);
        pdf.setTextColor(15, 23, 42);
        pdf.text(`${day.date} ${day.month}`, x + 3, curY + 8.5);
      });

      curY += headerH;

      staff.forEach((member) => {
        const stat = calculations.staffStats.find((s) => s.id === member.id);

        pdf.setFillColor(255, 255, 255);
        pdf.setDrawColor(226, 232, 240);
        pdf.rect(margin, curY, contentWidth, rowH, 'FD');

        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(9);
        pdf.setTextColor(15, 23, 42);
        pdf.text(member.name, margin + 3, curY + 5.5);

        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(7);
        pdf.setTextColor(100, 116, 139);
        pdf.text(`${stat?.shiftsCount || 0} shifts • ${stat?.totalHours || 0} hrs`, margin + 3, curY + 9.8);

        currentViewWeek.daysArray.forEach((day, idx) => {
          const x = margin + staffColW + idx * dayColW;
          pdf.line(x, curY, x, curY + rowH);

          const holiday = getStaffHolidayDetails(member.id, day.isoDate);
          const shift = member.shifts[day.key];
          const isOff = !shift || shift.isOff;

          if (holiday) {
            const isApp = holiday.status === 'approved';
            pdf.setFillColor(isApp ? 236 : 255, isApp ? 253 : 251, isApp ? 245 : 235);
            pdf.roundedRect(x + 1.5, curY + 1.2, dayColW - 3, rowH - 2.4, 1.2, 1.2, 'F');
            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(7.5);
            pdf.setTextColor(isApp ? 6 : 146, isApp ? 95 : 64, isApp ? 70 : 14);
            pdf.text('Holiday', x + 3.5, curY + 5.8);
            pdf.setFontSize(6);
            pdf.text(isApp ? 'APPROVED' : 'PENDING', x + 3.5, curY + 9.5);
          } else if (shift?.isPaidHoliday) {
            pdf.setFillColor(240, 249, 255);
            pdf.roundedRect(x + 1.5, curY + 1.2, dayColW - 3, rowH - 2.4, 1.2, 1.2, 'F');
            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(7.5);
            pdf.setTextColor(12, 74, 110);
            pdf.text('Paid Holiday', x + 3, curY + 5.8);
            pdf.setFontSize(6);
            pdf.text('ACCRUAL COVERED', x + 3, curY + 9.5);
          } else if (isOff) {
            pdf.setFont('helvetica', 'normal');
            pdf.setFontSize(8);
            pdf.setTextColor(148, 163, 184);
            pdf.text('OFF', x + dayColW / 2 - 3, curY + 7.5);
          } else {
            const cat = getCategoryConfig(shift.categoryId);
            const [r, g, b] = hexToRgb(cat.color);
            const breakdown = getShiftHoursBreakdown(shift, breakRules, member.isSalaried);

            pdf.setFillColor(248, 250, 252);
            pdf.roundedRect(x + 1.5, curY + 1.2, dayColW - 3, rowH - 2.4, 1.2, 1.2, 'F');
            pdf.setFillColor(r, g, b);
            pdf.rect(x + 1.5, curY + 1.2, 1.3, rowH - 2.4, 'F');

            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(7.8);
            pdf.setTextColor(15, 23, 42);
            pdf.text(getShiftCardDisplayText(shift), x + 4, curY + 5.8);

            pdf.setFont('helvetica', 'normal');
            pdf.setFontSize(6.6);
            pdf.setTextColor(100, 116, 139);
            const brkNote = breakdown.breakMinutes > 0
              ? ` (${breakdown.breakMinutes}m ${breakRules.paid ? 'paid' : 'unpaid'} brk)`
              : '';
            pdf.text(`${breakdown.paidHours}h${brkNote}`, x + 4, curY + 9.6);
          }
        });

        curY += rowH;
      });

      if (type === 'STAFF') {
        pdf.setFont('helvetica', 'italic');
        pdf.setFontSize(7.5);
        pdf.setTextColor(100, 116, 139);
        pdf.text(
          `Generated ${new Date().toLocaleDateString('en-GB')}  •  Please notify management immediately of any shift queries.`,
          margin,
          curY + 6
        );
      }

      if (type === 'FINANCIAL' || type === 'VARIANCE_REPORT') {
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
          pdf.rect(margin, curY, contentWidth, 6, 'FD');

          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(6.8);
          pdf.setTextColor(71, 85, 105);
          pdf.text(row.label.toUpperCase(), margin + 3, curY + 4);

          row.values.forEach((val, idx) => {
            const x = margin + staffColW + idx * dayColW;
            pdf.line(x, curY, x, curY + 6);
            pdf.setTextColor(15, 23, 42);
            pdf.text(val, x + 3, curY + 4);
          });
          curY += 6;
        });

        curY += 5;

        if (curY > pageHeight - 65) {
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
            sub: `30% Break-Even: £${calculations.breakEvenGrossSales.toFixed(0)} Gross`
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
          pdf.roundedRect(bx, curY, boxW, 16, 1.5, 1.5, 'FD');

          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(6.5);
          pdf.setTextColor(100, 116, 139);
          pdf.text(box.title, bx + 3, curY + 4.5);

          pdf.setFontSize(10.5);
          pdf.setTextColor(15, 23, 42);
          pdf.text(box.value, bx + 3, curY + 10.5);

          pdf.setFont('helvetica', 'normal');
          pdf.setFontSize(6.5);
          pdf.setTextColor(71, 85, 105);
          pdf.text(box.sub, bx + 3, curY + 14.3);
        });

        curY += 20;

        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(8.5);
        pdf.setTextColor(15, 23, 42);
        pdf.text('ITEMIZED COMMERCIAL PAYROLL BREAKDOWN BY EMPLOYEE & CATEGORY', margin, curY + 2.5);
        curY += 4.5;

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

        pdf.setFillColor(15, 23, 42);
        pdf.rect(margin, curY, contentWidth, 6, 'F');
        pdf.setFontSize(6.2);
        pdf.setTextColor(255, 255, 255);
        let px = margin;
        pCols.forEach((col) => {
          pdf.text(col.label, px + 2, curY + 4);
          px += col.w;
        });
        curY += 6;

        calculations.staffStats.forEach((s) => {
          pdf.setFillColor(255, 255, 255);
          pdf.setDrawColor(226, 232, 240);
          pdf.rect(margin, curY, contentWidth, 5.8, 'FD');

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
            pdf.text(val, rx + 2, curY + 4);
            rx += pCols[idx].w;
          });
          curY += 5.8;
        });

        pdf.setFillColor(241, 245, 249);
        pdf.rect(margin, curY, contentWidth, 6.8, 'FD');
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
          pdf.text(val, tx + 2, curY + 4.6);
          tx += pCols[idx].w;
        });
      }

      if (type === 'VARIANCE_REPORT') {
        pdf.addPage();
        let p2Y = margin;

        pdf.setFillColor(76, 29, 149);
        pdf.roundedRect(margin, p2Y, contentWidth, 16, 2, 2, 'F');

        pdf.setTextColor(255, 255, 255);
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(13);
        pdf.text(`${vNameUpper} — ACTUAL vs. PROJECTED VARIANCE  |  ${currentViewWeek.weekId}`, margin + 5, p2Y + 7);

        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(8.5);
        pdf.setTextColor(233, 213, 255);
        pdf.text(`Page 2 of 2  •  Side-by-Side Commercial & Staff Variance Analysis  •  ${weekRangeStr}`, margin + 5, p2Y + 12.5);

        p2Y += 22;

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
          pdf.rect(margin, p2Y, contentWidth, 6.5, 'F');
          pdf.setFontSize(7);
          pdf.setTextColor(255, 255, 255);
          let vx = margin;
          vCols.forEach((c) => {
            pdf.text(c.label, vx + 3, p2Y + 4.3);
            vx += c.w;
          });
          p2Y += 6.5;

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
            pdf.rect(margin, p2Y, contentWidth, 6.2, 'FD');

            pdf.setFont('helvetica', vr.highlight ? 'bold' : 'normal');
            pdf.setFontSize(7.5);
            pdf.setTextColor(15, 23, 42);

            let cx = margin;
            [vr.metric, vr.proj, vr.act, vr.diff].forEach((val, idx) => {
              if (idx === 3) pdf.setFont('helvetica', 'bold');
              pdf.text(val, cx + 3, p2Y + 4.3);
              cx += vCols[idx].w;
            });
            p2Y += 6.2;
          });

          p2Y += 8;

          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(9);
          pdf.setTextColor(15, 23, 42);
          pdf.text('2. STAFF-BY-STAFF HOURS & COST VARIANCE', margin, p2Y);
          p2Y += 4;

          const sCols = [
            { label: 'TEAM MEMBER', w: 55 },
            { label: 'PROJ HOURS', w: 32 },
            { label: 'ACTUAL HOURS', w: 34 },
            { label: 'HOURS DIFF', w: 32 },
            { label: 'PROJ TOTAL COST', w: 40 },
            { label: 'ACTUAL TOTAL COST', w: 42 },
            { label: 'COST VARIANCE', w: contentWidth - 235 }
          ];

          pdf.setFillColor(15, 23, 42);
          pdf.rect(margin, p2Y, contentWidth, 6.5, 'F');
          pdf.setFontSize(6.5);
          pdf.setTextColor(255, 255, 255);
          let sx = margin;
          sCols.forEach((c) => {
            pdf.text(c.label, sx + 2.5, p2Y + 4.3);
            sx += c.w;
          });
          p2Y += 6.5;

          const allStaffIds = Array.from(
            new Set([
              ...calculations.staffStats.map((s) => s.id),
              ...Object.keys(projectedSummary.perStaff)
            ])
          );

          allStaffIds.forEach((sid) => {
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
            pdf.rect(margin, p2Y, contentWidth, 6, 'FD');

            pdf.setFont('helvetica', 'normal');
            pdf.setFontSize(7.5);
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
              pdf.text(val, scx + 2.5, p2Y + 4.2);
              scx += sCols[idx].w;
            });
            p2Y += 6;
          });
        }
      }

      pdf.save(`${venueId}-${activeMode}-${currentViewWeek.weekId}-${type}.pdf`);
    } catch (err) {
      console.error('PDF export failed:', err);
      alert(`PDF generation failed: ${err.message}`);
    } finally {
      setIsExportingPdf(false);
      setShowPdfModal(false);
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

  const handleAddNewStaff = async (e) => {
    e.preventDefault();
    if (!newStaffName.trim() || !supabase) return;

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
      is_cover_only: newStaffIsCoverOnly,
      is_salaried: newStaffIsCoverOnly ? false : newStaffIsSalaried,
      annual_salary: !newStaffIsCoverOnly && newStaffIsSalaried ? Number(newStaffSalary) : 0,
      contract_hours: !newStaffIsCoverOnly && newStaffIsSalaried ? Number(newStaffContractHours) : 0,
      rate: Number(newStaffRate) || 13.00,
      target_weekly_hours: Number(newStaffTargetHours) || 35,
      on_cost_pct: onCostPctValue,
      availability: { mon: 'FULL', tue: 'FULL', wed: 'FULL', thu: 'FULL', fri: 'FULL', sat: 'FULL', sun: 'FULL' },
      is_active: true,
      display_order: order
    };

    const { error } = await supabase.from('venue_staff').insert(payload);
    if (!error) {
      setNewStaffName('');
      setNewStaffPhone('');
      setNewStaffEmail('');
      setNewStaffOnCostPreset('DEFAULT');
      setNewStaffCustomOnCost('28.4');
      fetchVenueStaffAndConfig();
    }
  };

  const handleAddSubAccount = async (e) => {
    e.preventDefault();
    if (!newSubName.trim() || !newSubUsername.trim() || !newSubPasscode.trim() || !supabase) return;

    const cleanUser = newSubUsername.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
    const { error } = await supabase.from('venue_sub_accounts').insert({
      venue_id: venueId,
      name: newSubName.trim(),
      username: cleanUser,
      passcode: newSubPasscode.trim(),
      is_active: true
    });

    if (error) {
      alert(error.message.includes('unique') ? 'That sub-account username is already taken.' : error.message);
      return;
    }

    setNewSubName('');
    setNewSubUsername('');
    setNewSubPasscode('');
    fetchVenueStaffAndConfig();
  };

  const handleDeleteSubAccount = async (id) => {
    if (!supabase) return;
    await supabase.from('venue_sub_accounts').delete().eq('id', id);
    fetchVenueStaffAndConfig();
  };

  const openEditStaffModal = (member) => {
    setEditingStaffMember(member);
    setEditStaffName(member.name);
    setEditStaffPhone(member.phone || '');
    setEditStaffEmail(member.email || '');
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

    const isCover = Boolean(editingStaffMember.is_cover_only);
    const onCostPctValue = isCover ? null : resolveOnCostPct(editStaffOnCostPreset, editStaffCustomOnCost);

    const updates = {
      name: editStaffName.trim(),
      phone: editStaffPhone.trim() || null,
      email: editStaffEmail.trim() || null,
      is_salaried: isCover ? false : editStaffIsSalaried,
      annual_salary: !isCover && editStaffIsSalaried ? Number(editStaffSalary) : 0,
      contract_hours: !isCover && editStaffIsSalaried ? Number(editStaffContractHours) : 0,
      rate: Number(editStaffRate) || 13.00,
      target_weekly_hours: Number(editStaffTargetHours) || 35,
      on_cost_pct: onCostPctValue
    };

    const { error } = await supabase.from('venue_staff').update(updates).eq('id', editingStaffMember.id);
    if (!error) {
      setEditingStaffMember(null);
      fetchVenueStaffAndConfig();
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

  const handleUpdateAvailability = async (staffId, dayKey, status) => {
    const target = venueStaffList.find(s => s.id === staffId);
    if (!target || !supabase) return;

    const updatedAvail = {
      ...(target.availability || {}),
      [dayKey]: status
    };

    await supabase.from('venue_staff').update({ availability: updatedAvail }).eq('id', staffId);
    setVenueStaffList(prev => prev.map(s => s.id === staffId ? { ...s, availability: updatedAvail } : s));
    setStaff(prev => prev.map(s => s.id === staffId ? { ...s, availability: updatedAvail } : s));
  };

  const handleTogglePaidBreaks = async () => {
    const updated = { ...breakRules, paid: !breakRules.paid };
    setBreakRules(updated);
    if (supabase) {
      await supabase.from('venue_settings').upsert({
        id: configRecordId,
        venue_id: venueId,
        break_rules: updated
      }, { onConflict: 'id' });
    }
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
    if (supabase) {
      await supabase.from('venue_settings').upsert({
        id: configRecordId,
        venue_id: venueId,
        break_rules: updated
      }, { onConflict: 'id' });
    }
  };

  const handleRemoveBreakTier = async (idx) => {
    const updatedTiers = (breakRules.tiers || []).filter((_, i) => i !== idx);
    const updated = { ...breakRules, tiers: updatedTiers };
    setBreakRules(updated);
    if (supabase) {
      await supabase.from('venue_settings').upsert({
        id: configRecordId,
        venue_id: venueId,
        break_rules: updated
      }, { onConflict: 'id' });
    }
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
    if (!supabase) return;
    await supabase.from('venue_settings').upsert({
      id: configRecordId,
      venue_id: venueId,
      standard_daily_hours: benchmarks.hours,
      standard_staff_count: benchmarks.staffCount
    }, { onConflict: 'id' });
    alert('Benchmarks saved successfully.');
  };

  const handleAddCategory = async (e) => {
    e.preventDefault();
    if (!newCatLabel.trim() || !supabase) return;

    const id = newCatLabel.toUpperCase().replace(/[^A-Z0-9]/g, '_') + '_' + Math.floor(10 + Math.random() * 89);
    const newCat = {
      id,
      label: newCatLabel.trim(),
      color: newCatColor,
      bg: `${newCatColor}15`,
      text: newCatColor
    };

    const updated = [...categories, newCat];
    setCategories(updated);
    await supabase.from('venue_settings').upsert({
      id: configRecordId,
      venue_id: venueId,
      shift_categories: updated
    }, { onConflict: 'id' });
    setNewCatLabel('');
  };

  const handleStartEditCategory = (cat) => {
    setEditingCategoryId(cat.id);
    setEditCategoryLabel(cat.label);
    setEditCategoryColor(cat.color);
  };

  const handleSaveEditCategory = async (catId) => {
    if (!editCategoryLabel.trim() || !supabase) return;

    const updated = categories.map(c => {
      if (c.id === catId) {
        return {
          ...c,
          label: editCategoryLabel.trim(),
          color: editCategoryColor,
          bg: `${editCategoryColor}15`,
          text: editCategoryColor
        };
      }
      return c;
    });

    setCategories(updated);
    setEditingCategoryId(null);
    await supabase.from('venue_settings').upsert({
      id: configRecordId,
      venue_id: venueId,
      shift_categories: updated
    }, { onConflict: 'id' });
  };

  const handleRemoveCategory = async (catId) => {
    if (!supabase) return;
    const updated = categories.filter(c => c.id !== catId);
    setCategories(updated);
    await supabase.from('venue_settings').upsert({
      id: configRecordId,
      venue_id: venueId,
      shift_categories: updated
    }, { onConflict: 'id' });
  };

  const handleToggleShiftDisplayMode = async (nextMode) => {
    setShiftDisplayMode(nextMode);
    if (supabase) {
      await supabase.from('venue_settings').upsert({
        id: configRecordId,
        venue_id: venueId,
        shift_display_mode: nextMode
      }, { onConflict: 'id' });
    }
  };

  const handleAddPreset = async (e) => {
    e.preventDefault();
    if (!newPresetLabel.trim() || !supabase) return;

    const newObj = {
      label: newPresetLabel.trim(),
      start: newPresetStart,
      end: newPresetEnd,
      categoryId: newPresetCategory || categories[0]?.id || 'DEFAULT'
    };

    const updated = {
      ...presetsByDay,
      [presetDayTarget]: [...(presetsByDay[presetDayTarget] || []), newObj]
    };

    setPresetsByDay(updated);
    await supabase.from('venue_settings').upsert({
      id: configRecordId,
      venue_id: venueId,
      presets_by_day: updated
    }, { onConflict: 'id' });
    setNewPresetLabel('');
  };

  const handleRemovePreset = async (dayKey, index) => {
    if (!supabase) return;
    const updatedDayList = (presetsByDay[dayKey] || []).filter((_, i) => i !== index);
    const updated = { ...presetsByDay, [dayKey]: updatedDayList };
    setPresetsByDay(updated);
    await supabase.from('venue_settings').upsert({
      id: configRecordId,
      venue_id: venueId,
      presets_by_day: updated
    }, { onConflict: 'id' });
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
      {/* STICKY TOP HEADER */}
      <div className="max-w-[1400px] mx-auto sticky top-1 sm:top-2 z-30 bg-white/95 backdrop-blur rounded-xl shadow-sm border border-slate-200/80 p-2 sm:p-2.5 mb-2 sm:mb-2.5 relative">
        
        {/* --- MOBILE COMPACT HEADER (< 768px ONLY) --- */}
        <div className="flex md:hidden flex-col gap-1.5">
          {/* Line 1: Venue Name, Mode Pill, Week Picker & Icon Actions on One Line */}
          <div className="flex items-center justify-between gap-1 overflow-x-auto no-scrollbar">
            <div className="flex items-center gap-1 shrink-0">
              <span className="font-black text-slate-900 text-xs truncate max-w-[78px]">
                {activeVenue.venue_name}
              </span>

              <div className="flex items-center bg-slate-100 p-0.5 rounded-md text-[9px] font-extrabold">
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
                className="bg-slate-100 px-1.5 py-0.5 rounded-md text-[10px] font-extrabold text-slate-700 flex items-center gap-0.5"
              >
                <CalendarIcon className="w-2.5 h-2.5 text-purple-600" />
                <span>{currentViewWeek.weekId.replace(/^\d{4}-/, '')}</span>
              </button>
            </div>

            {/* Single-Line Compact Icon Controls: Availability(Clock), Holiday, Lock, Settings(Cog), PDF, Logout */}
            <div className="flex items-center gap-1 shrink-0">
              <button
                onClick={() => setShowAvailabilityOverlay(!showAvailabilityOverlay)}
                className={`p-1.5 rounded-lg border transition ${
                  showAvailabilityOverlay
                    ? 'bg-rose-50 border-rose-200 text-rose-700'
                    : 'bg-white border-slate-200 text-slate-500'
                }`}
                title="Availability"
              >
                <Clock className="w-3.5 h-3.5" />
              </button>

              <button
                onClick={() => setShowGmPortal(true)}
                className="px-2 py-1 rounded-lg font-bold text-[10px] bg-purple-50 text-purple-900 border border-purple-200 flex items-center gap-1"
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
                className="p-1.5 rounded-lg bg-slate-50 text-slate-700 border border-slate-200"
                title="Lock Dates"
              >
                <CalendarX2 className="w-3.5 h-3.5" />
              </button>

              <button
                onClick={() => setShowSettings(true)}
                className="p-1.5 rounded-lg bg-slate-900 text-white"
                title="Settings"
              >
                <Sliders className="w-3.5 h-3.5" />
              </button>

              <button
                onClick={() => setShowPdfModal(true)}
                className="p-1.5 rounded-lg bg-white text-slate-700 border border-slate-200"
                title="Save PDF"
              >
                <Download className="w-3.5 h-3.5" />
              </button>

              <button
                onClick={handleVenueLogout}
                className="p-1.5 rounded-lg border border-slate-200 text-slate-500"
                title="Sign out"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Line 2: Compact Financials + Day / Full-Week Switcher */}
          <div className="flex items-center justify-between text-[10px] text-slate-500 font-semibold pt-1 border-t border-slate-100">
            <div className="flex items-center gap-1.5 truncate">
              <span>Net: <strong className="text-slate-900">£{calculations.totalWeeklyNetSales.toFixed(0)}</strong></span>
              <span>•</span>
              <span>
                Labour: <strong className={calculations.overallLabourPct <= 30 ? 'text-emerald-700' : 'text-rose-700'}>
                  {calculations.overallLabourPct.toFixed(1)}%
                </strong>
              </span>
            </div>

            <div className="flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-md text-[9px] font-extrabold shrink-0">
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

        {/* --- DESKTOP HEADER (UNCHANGED ON md+ SCREENS) --- */}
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
                <span>Loaded Labour: <strong className="text-slate-900">£{calculations.totalEmployerCost.toFixed(2)} ({calculations.overallLabourPct.toFixed(1)}%)</strong></span>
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
              onClick={() => setShowPdfModal(true)}
              className="px-2.5 py-1.5 rounded-lg font-semibold text-xs bg-white text-slate-700 border border-slate-200 hover:bg-slate-50 transition flex items-center gap-1 shadow-sm active:scale-95"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Save PDF</span>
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

      {/* --- IPHONE PORTRAIT MINIMAL VIEW (< 768px ONLY) --- */}
      {mobileViewMode === 'MINIMAL' && (
        <div className="md:hidden max-w-[1400px] mx-auto space-y-2.5 mb-3">
          <div className="bg-white rounded-2xl border border-slate-200/80 p-2.5 shadow-xs space-y-2.5">
            <div className="grid grid-cols-7 gap-1">
              {currentViewWeek.daysArray.map((d) => {
                const selected = d.key === activeMobileDayObj.key;
                const dayHrs = calculations.dailyMetrics[d.key]?.hours || 0;
                return (
                  <button
                    key={d.key}
                    type="button"
                    onClick={() => setMobileSelectedDay(d.key)}
                    className={`py-1.5 rounded-xl border text-center transition ${
                      selected
                        ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200/70'
                    }`}
                  >
                    <div className="text-[9px] font-black uppercase">{d.label}</div>
                    <div className="text-xs font-extrabold leading-tight">{d.date}</div>
                    <div className={`text-[9px] font-semibold ${selected ? 'text-purple-200' : 'text-slate-400'}`}>
                      {dayHrs}h
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between bg-slate-50 border border-slate-200/80 rounded-xl px-3 py-2">
              <div>
                <div className="text-[10px] font-bold uppercase text-slate-400">
                  {activeMobileDayObj.label} {activeMobileDayObj.date} {activeMobileDayObj.month} Takings
                </div>
                <div className="text-[11px] font-semibold text-slate-600">
                  Paid Hours: <strong className="text-slate-900">{calculations.dailyMetrics[activeMobileDayObj.key]?.hours || 0}h</strong>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <span className="text-xs font-bold text-slate-500">£</span>
                <input
                  type="number"
                  step="50"
                  disabled={isPublished}
                  value={grossSales[activeMobileDayObj.key] || ''}
                  placeholder="0"
                  onChange={(e) => {
                    const updated = { ...grossSales, [activeMobileDayObj.key]: e.target.value };
                    setGrossSales(updated);
                    persistChanges(staff, updated, draftStatus);
                  }}
                  className="w-24 text-right border border-slate-200 rounded-lg px-2 py-1 font-extrabold bg-white text-slate-900"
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
                className="w-full py-3 rounded-xl border-2 border-dashed border-purple-300 bg-purple-50/40 text-purple-900 font-extrabold text-xs"
              >
                + Add Team
              </button>
            ) : (
              <div className="divide-y divide-slate-100">
                {staff.map((member) => {
                  const stat = calculations.staffStats.find((s) => s.id === member.id);
                  const shift = member.shifts[activeMobileDayObj.key];
                  const isOff = !shift || shift.isOff;
                  const breakdown = getShiftHoursBreakdown(shift, breakRules, member.isSalaried);
                  const catConfig = getCategoryConfig(shift?.categoryId);

                  return (
                    <div
                      key={member.id}
                      onClick={() => {
                        if (isPublished) return;
                        setActiveCell({ staffId: member.id, dayKey: activeMobileDayObj.key });
                        if (shift && !shift.isOff && !shift.isPaidHoliday) {
                          setCustomStart(shift.start || '16:00');
                          setCustomEnd(shift.end || '01:00');
                          setCustomCategory(shift.categoryId || categories[0]?.id || '');
                        } else {
                          setCustomCategory(categories[0]?.id || '');
                        }
                      }}
                      className={`py-2.5 flex items-center justify-between gap-2 ${
                        isPublished ? 'cursor-default' : 'cursor-pointer active:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-extrabold text-slate-900 text-xs truncate">{member.name}</span>
                          {stat?.isOverStandard && (
                            <span className="text-[9px] font-black text-amber-700 bg-amber-50 border border-amber-200 px-1 rounded">
                              +{stat.hoursDiff}h
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400 font-semibold">
                          Week Total: <strong className="text-slate-700">{stat?.totalHours || 0}h</strong>
                        </div>
                      </div>

                      {shift?.isPaidHoliday ? (
                        <span className="px-2.5 py-1 rounded-lg bg-sky-50 border border-sky-200 text-sky-900 font-bold text-[11px]">
                          Paid Holiday
                        </span>
                      ) : isOff ? (
                        <span className="px-2.5 py-1 rounded-lg border border-dashed border-slate-200 text-slate-400 text-[11px] font-semibold">
                          OFF
                        </span>
                      ) : (
                        <div
                          style={{
                            backgroundColor: catConfig.bg || '#F5F3FF',
                            borderLeftColor: catConfig.color || '#8B5CF6',
                            color: catConfig.text || '#4C1D95'
                          }}
                          className="px-2.5 py-1 rounded-lg border border-slate-200/60 border-l-[3px] font-bold text-[11px] flex items-center gap-2 shrink-0"
                        >
                          <span>{getShiftCardDisplayText(shift)}</span>
                          <span className="text-[10px] opacity-75">{breakdown.paidHours}h</span>
                        </div>
                      )}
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
                  <th className="p-2 sm:p-2.5 w-32 sm:w-36 min-w-[110px] sm:min-w-[120px] text-[11px] font-semibold text-slate-500 uppercase tracking-wider sticky left-0 bg-slate-50 z-30 border-r border-slate-200/80 rounded-tl-xl">
                    Staff
                  </th>
                  {currentViewWeek.daysArray.map(day => {
                    const isDayLocked = lockedDates.some(l => l.date === day.isoDate);
                    const isSunday = day.key === 'sun';
                    return (
                      <th key={day.key} className={`p-2 sm:p-2.5 min-w-[115px] sm:min-w-[125px] border-l border-slate-200/60 ${isSunday ? 'rounded-tr-xl' : ''}`}>
                        <div className="flex flex-col">
                          <div className="flex items-center justify-between gap-1">
                            <div className="flex items-center gap-1">
                              <span className="text-[10px] font-bold text-slate-400 tracking-wider">{day.label}</span>
                              {isDayLocked && (
                                <span className="text-[9px] font-black text-rose-600 bg-rose-50 px-1 rounded flex items-center gap-0.5">
                                  <Lock className="w-2.5 h-2.5" /> Locked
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
                          <span className="text-base font-extrabold text-slate-900 leading-tight">
                            {day.date} <span className="text-[10px] font-normal text-slate-400">{day.month}</span>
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
                        {/* Sticky Staff Column: z-20 + solid bg-white so scrolling shift cards slide cleanly underneath */}
                        <td className={`${compactView ? 'px-2 py-1' : 'p-2 sm:p-2.5'} sticky left-0 bg-white z-20 border-r border-slate-200/80 shadow-[2px_0_6px_rgba(15,23,42,0.03)]`}>
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-bold text-slate-900 text-xs sm:text-sm tracking-tight truncate">{member.name}</span>
                            {stat?.isOverStandard && (
                              <span 
                                className="text-[9px] font-black text-amber-700 bg-amber-50 border border-amber-200 px-1 rounded shrink-0"
                                title={`Scheduled ${stat.totalHours}h (Target: ${stat.targetHours}h)`}
                              >
                                +{stat.hoursDiff}h
                              </span>
                            )}
                          </div>
                          {compactView ? (
                            <div className="text-[10px] font-bold text-slate-600 leading-tight">
                              {stat?.totalHours}h
                            </div>
                          ) : (
                            <div className="text-[10px] font-medium text-slate-400 mt-0.5 flex flex-wrap items-center gap-1">
                              <span>{stat?.shiftsCount} sh • <strong className="text-slate-700">{stat?.totalHours}h</strong></span>
                              {member.isSalaried && (
                                <span className="text-[9px] font-black text-purple-700 bg-purple-50 px-1 rounded">
                                  Salary
                                </span>
                              )}
                              {member.isCoverOnly && (
                                <span className="text-[9px] font-black text-sky-700 bg-sky-50 px-1 rounded">
                                  Cover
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
                          const breakdown = getShiftHoursBreakdown(shift, breakRules, member.isSalaried);
                          const catConfig = getCategoryConfig(shift?.categoryId);
                          const avail = member.availability ? member.availability[day.key] || 'FULL' : 'FULL';

                          return (
                            <td 
                              key={day.key}
                              onClick={() => {
                                if (isPublished) return;
                                setActiveCell({ staffId: member.id, dayKey: day.key });
                                if (shift && !shift.isOff && !shift.isPaidHoliday) {
                                  setCustomStart(shift.start || '16:00');
                                  setCustomEnd(shift.end || '01:00');
                                  setCustomCategory(shift.categoryId || categories[0]?.id || '');
                                } else {
                                  setCustomCategory(categories[0]?.id || '');
                                }
                              }}
                              className={`${compactView ? 'p-0.5' : 'p-1 sm:p-1.5'} border-l border-slate-200/60 align-top relative group ${
                                isPublished ? 'cursor-default' : 'cursor-pointer'
                              }`}
                            >
                              {showAvailabilityOverlay && (
                                <>
                                  {avail === 'AM' && (
                                    <div className="absolute inset-y-0 right-0 w-1/2 bg-rose-500/15 border-l border-dashed border-rose-300 pointer-events-none rounded-r-lg z-0" title="Available AM only" />
                                  )}
                                  {avail === 'PM' && (
                                    <div className="absolute inset-y-0 left-0 w-1/2 bg-rose-500/15 border-r border-dashed border-rose-300 pointer-events-none rounded-l-lg z-0" title="Available PM only" />
                                  )}
                                  {avail === 'NONE' && (
                                    <div className="absolute inset-0 bg-rose-500/20 border border-rose-300 pointer-events-none rounded-lg z-0" title="Unavailable all day" />
                                  )}
                                </>
                              )}

                              {/* z-0 so shift cards never float over sticky z-20 Staff column */}
                              <div className="relative z-0">
                                {holiday ? (
                                  compactView ? (
                                    <div className={`h-7 rounded-md px-1.5 border border-l-[3px] flex items-center justify-between text-[10px] font-bold ${
                                      holiday.status === 'approved'
                                        ? 'bg-[#ECFDF5] border-emerald-200 border-l-[#10B981] text-emerald-900'
                                        : 'bg-[#FFFBEB] border-amber-200 border-l-[#F59E0B] text-amber-900'
                                    }`}>
                                      <span>Holiday</span>
                                      <Plane className="w-3 h-3" />
                                    </div>
                                  ) : holiday.status === 'approved' ? (
                                    <div className="h-12 rounded-lg p-1.5 bg-[#ECFDF5] border border-emerald-200/60 border-l-[3.5px] border-l-[#10B981] flex flex-col justify-between shadow-xs">
                                      <div className="flex items-center justify-between text-emerald-950 font-bold text-[11px]">
                                        <span>Holiday</span>
                                        <Plane className="w-3.5 h-3.5 text-emerald-600" />
                                      </div>
                                      <div className="flex items-center justify-between text-[9px] font-extrabold uppercase tracking-wider text-emerald-700">
                                        <span>Approved</span>
                                        {holiday.totalClashes > 1 && (
                                          <span className="bg-emerald-200/70 text-emerald-900 px-1 rounded">
                                            #{holiday.queuePosition}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  ) : (
                                    <div className={`h-12 rounded-lg p-1.5 border border-l-[3.5px] flex flex-col justify-between shadow-xs ${
                                      holiday.isFirst 
                                        ? 'bg-[#FFFBEB] border-amber-200/60 border-l-[#F59E0B]' 
                                        : 'bg-[#FEF2F2] border-rose-200/60 border-l-[#EF4444]'
                                    }`}>
                                      <div className="flex items-center justify-between font-bold text-[11px]">
                                        <span className={holiday.isFirst ? 'text-amber-950' : 'text-rose-950'}>
                                          Holiday
                                        </span>
                                        <Plane className={`w-3.5 h-3.5 ${holiday.isFirst ? 'text-amber-600' : 'text-rose-500'}`} />
                                      </div>

                                      <div className="flex items-center justify-between text-[9px] font-extrabold">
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
                                  compactView ? (
                                    <div className="h-7 rounded-md px-1.5 bg-sky-50 border border-sky-200 border-l-[3px] border-l-sky-500 flex items-center justify-between text-sky-900 font-bold text-[10px]">
                                      <span>Paid Hol</span>
                                      <Umbrella className="w-3 h-3 text-sky-600" />
                                    </div>
                                  ) : (
                                    <div className="h-12 rounded-lg p-1.5 bg-sky-50 border border-sky-200/80 border-l-[3.5px] border-l-sky-500 flex flex-col justify-between shadow-xs" title="Excluded from weekly wage total — covered by holiday accrual">
                                      <div className="flex items-center justify-between text-sky-950 font-bold text-[11px]">
                                        <span>Paid Holiday</span>
                                        <Umbrella className="w-3.5 h-3.5 text-sky-600" />
                                      </div>
                                      <span className="text-[8.5px] font-extrabold text-sky-700 uppercase tracking-tight">
                                        Covered by accrual
                                      </span>
                                    </div>
                                  )
                                ) : isOff ? (
                                  <div className={`${compactView ? 'h-7 rounded-md' : 'h-12 rounded-lg'} border border-dashed border-slate-200 flex items-center justify-center text-slate-300 ${
                                    !isPublished ? 'group-hover:border-purple-300 group-hover:text-purple-500 group-hover:bg-purple-50/20' : ''
                                  } transition`}>
                                    {!isPublished && <Plus className="w-3 h-3" />}
                                  </div>
                                ) : compactView ? (
                                  <div
                                    style={{
                                      backgroundColor: catConfig.bg || '#F5F3FF',
                                      borderLeftColor: catConfig.color || '#8B5CF6',
                                      color: catConfig.text || '#4C1D95'
                                    }}
                                    className="h-7 rounded-md px-1.5 border border-slate-200/50 border-l-[3px] flex items-center font-bold text-[11px] truncate"
                                  >
                                    {getShiftCardDisplayText(shift)}
                                  </div>
                                ) : (
                                  <div 
                                    style={{ 
                                      backgroundColor: catConfig.bg || '#F5F3FF',
                                      borderLeftColor: catConfig.color || '#8B5CF6'
                                    }}
                                    className="h-12 rounded-lg p-1.5 border border-slate-200/50 border-l-[3.5px] flex flex-col justify-between shadow-xs hover:shadow-sm transition"
                                  >
                                    <div style={{ color: catConfig.text || '#4C1D95' }} className="font-bold text-[11px] leading-tight truncate">
                                      {getShiftCardDisplayText(shift)}
                                    </div>
                                    <div className="flex items-center justify-between text-[9px] font-medium text-slate-600">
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
                  <td className="p-2 sm:p-2.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 sticky left-0 bg-slate-50 z-30 border-r border-slate-200/80">
                    Daily Paid Hours
                  </td>
                  {currentViewWeek.daysArray.map(day => {
                    const metric = calculations.dailyMetrics[day.key];
                    return (
                      <td key={day.key} className="p-2 sm:p-2.5 border-l border-slate-200/60 text-center">
                        <div className="flex items-center justify-center gap-1">
                          <span className="font-bold text-slate-900 text-xs">{metric.hours}h</span>
                          {metric.isHoursOver && (
                            <span 
                              className="text-[9px] font-bold text-amber-700 bg-amber-100 px-1 rounded flex items-center gap-0.5"
                              title={`Target: ${metric.targetHours}h (+${metric.hoursOverDiff.toFixed(1)}h)`}
                            >
                              +{metric.hoursOverDiff.toFixed(0)}h
                            </span>
                          )}
                        </div>
                        <div className="text-[9px] text-slate-400 font-normal">
                          target: {metric.targetHours}h
                        </div>
                      </td>
                    );
                  })}
                </tr>

                <tr className="border-b border-slate-200/60">
                  <td className="p-2 sm:p-2.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 sticky left-0 bg-slate-50 z-30 border-r border-slate-200/80">
                    <div className="flex items-center justify-between">
                      <span className="font-extrabold text-slate-900">Gross Takings (£)</span>
                      <span className="text-[8px] bg-slate-200 text-slate-700 px-1 rounded">Inc VAT</span>
                    </div>
                  </td>
                  {currentViewWeek.daysArray.map(day => (
                    <td key={day.key} className="p-1 border-l border-slate-200/60">
                      <input
                        type="number"
                        step="50"
                        disabled={isPublished}
                        value={grossSales[day.key] || ''}
                        placeholder="0"
                        onChange={(e) => {
                          const updated = { ...grossSales, [day.key]: e.target.value };
                          setGrossSales(updated);
                          persistChanges(staff, updated, draftStatus);
                        }}
                        className={`w-full text-center border rounded px-1 py-0.5 text-xs font-bold ${
                          isPublished ? 'bg-slate-100 text-slate-500 cursor-not-allowed' : 'bg-white text-slate-900'
                        }`}
                      />
                    </td>
                  ))}
                </tr>

                <tr className="border-b border-slate-200/60 bg-purple-50/30">
                  <td className="p-2 sm:p-2.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 sticky left-0 bg-slate-50 z-30 border-r border-slate-200/80">
                    <div className="flex items-center justify-between">
                      <span>Net Sales (£)</span>
                      <span className="text-[9px] text-slate-400 font-normal">/ 1.20</span>
                    </div>
                  </td>
                  {currentViewWeek.daysArray.map(day => {
                    const metric = calculations.dailyMetrics[day.key];
                    return (
                      <td key={day.key} className="p-2 sm:p-2.5 border-l border-slate-200/60 text-center font-bold text-slate-700 text-xs">
                        £{metric.netSales.toFixed(0)}
                      </td>
                    );
                  })}
                </tr>

                <tr>
                  <td className="p-2 sm:p-2.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 sticky left-0 bg-slate-50 z-30 border-r border-slate-200/80 rounded-bl-xl">
                    Daily Labour % (Loaded)
                  </td>
                  {currentViewWeek.daysArray.map((day, idx) => {
                    const pct = calculations.dailyMetrics[day.key].labourPct;
                    const isGood = pct <= 30;
                    return (
                      <td key={day.key} className={`p-2 sm:p-2.5 border-l border-slate-200/60 text-center ${idx === 6 ? 'rounded-br-xl' : ''}`}>
                        <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-extrabold ${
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
        <div className="max-w-[1400px] mx-auto bg-white rounded-xl shadow-sm border border-slate-200/80 p-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
              <div className="flex items-center justify-between text-slate-500 text-[11px] font-bold uppercase tracking-wider mb-1">
                <span>Gross Takings</span>
                <Receipt className="w-3.5 h-3.5 text-slate-400" />
              </div>
              <div className="text-xl font-black text-slate-900 tracking-tight">
                £{calculations.totalWeeklyGrossSales.toFixed(2)}
              </div>
              <div className="text-[10px] text-slate-400 font-medium mt-0.5">
                Inc. 20% VAT (£{(calculations.totalWeeklyGrossSales - calculations.totalWeeklyNetSales).toFixed(2)})
              </div>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
              <div className="flex items-center justify-between text-slate-500 text-[11px] font-bold uppercase tracking-wider mb-1">
                <span>Net Sales</span>
                <DollarSign className="w-3.5 h-3.5 text-slate-400" />
              </div>
              <div className="text-xl font-black text-purple-900 tracking-tight">
                £{calculations.totalWeeklyNetSales.toFixed(2)}
              </div>
              <div className="text-[10px] text-slate-400 font-medium mt-0.5">
                Break-even @ 30%: <strong>£{calculations.breakEvenGrossSales.toFixed(0)} Gross</strong>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
              <div className="flex items-center justify-between text-slate-500 text-[11px] font-bold uppercase tracking-wider mb-1">
                <span>Base Pay vs. Loaded</span>
                <Clock className="w-3.5 h-3.5 text-slate-400" />
              </div>
              <div className="text-xl font-black text-slate-900 tracking-tight">
                £{calculations.totalEmployerCost.toFixed(2)}
              </div>
              <div className="text-[10px] text-slate-500 font-medium mt-0.5">
                Base: <strong>£{calculations.totalGrossWage.toFixed(2)}</strong> ({calculations.rawWagePct.toFixed(1)}%) • {calculations.totalWeeklyHours}h ({breakRules.paid ? 'Paid Brks' : 'Unpaid Brks'})
              </div>
            </div>

            <div className={`p-3 rounded-xl border ${
              calculations.overallLabourPct <= 30 
                ? 'bg-emerald-50/70 border-emerald-200' 
                : 'bg-rose-50/70 border-rose-200'
            }`}>
              <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider mb-1">
                <span className={calculations.overallLabourPct <= 30 ? 'text-emerald-900' : 'text-rose-900'}>
                  Loaded Labour %
                </span>
                <TrendingUp className={`w-3.5 h-3.5 ${calculations.overallLabourPct <= 30 ? 'text-emerald-600' : 'text-rose-600'}`} />
              </div>
              <div className={`text-xl font-black tracking-tight ${
                calculations.overallLabourPct <= 30 ? 'text-emerald-950' : 'text-rose-950'
              }`}>
                {calculations.overallLabourPct.toFixed(1)}%
              </div>
              <div className="text-[10px] font-semibold mt-0.5 flex items-center justify-between">
                <span className={calculations.overallLabourPct <= 30 ? 'text-emerald-700' : 'text-rose-700'}>
                  {calculations.overallLabourPct <= 30 ? '✓ Under 30% Ceiling' : '⚠️ Over 30% Ceiling'}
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
            <div className="flex items-center justify-between pb-2 mb-2">
              <span className="font-extrabold text-slate-900 text-xs sm:text-sm flex items-center gap-1.5">
                <DollarSign className="w-4 h-4 text-purple-600" />
                Itemized Payroll Breakdown (Base Pay, NI, Pension & Holiday Accrual)
              </span>
              <span className="text-[11px] text-slate-500 font-medium">
                Salaried & Cover Staff: <strong className="text-slate-900">0% Holiday Accrual</strong> • Cover NI above £96/wk
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="text-slate-400 font-bold text-[10px] uppercase border-b border-slate-100">
                    <th className="pb-1.5">Staff</th>
                    <th className="pb-1.5">Paid Hours</th>
                    <th className="pb-1.5">Rate</th>
                    <th className="pb-1.5">Base Pay</th>
                    <th className="pb-1.5">ER NI</th>
                    <th className="pb-1.5">Pension</th>
                    <th className="pb-1.5">Holiday Accrual</th>
                    <th className="pb-1.5">Rule / Basis</th>
                    <th className="pb-1.5 text-right font-black text-slate-900">Total Employer Cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {calculations.staffStats.map(s => (
                    <tr key={s.id} className="text-slate-700 hover:bg-slate-50/50">
                      <td className="py-2 font-bold text-slate-900 flex items-center gap-1.5">
                        <span>{s.name}</span>
                        {s.isSalaried && (
                          <span className="text-[9px] font-black px-1.5 rounded bg-purple-50 text-purple-800">
                            Salary
                          </span>
                        )}
                        {s.isCoverOnly && (
                          <span className="text-[9px] font-black px-1.5 rounded bg-sky-50 text-sky-800">
                            Cover
                          </span>
                        )}
                        {s.paidHolidayCount > 0 && (
                          <span className="text-[9px] font-bold px-1.5 rounded bg-sky-50 text-sky-700 border border-sky-200/70">
                            {s.paidHolidayCount}d Paid Hol
                          </span>
                        )}
                      </td>
                      <td className="py-2">{s.totalHours}h</td>
                      <td className="py-2 text-slate-500">£{s.effectiveRate.toFixed(2)}/h</td>
                      <td className="py-2 font-semibold">£{s.gross.toFixed(2)}</td>
                      <td className="py-2 text-slate-600">£{s.ni.toFixed(2)}</td>
                      <td className="py-2 text-slate-600">£{s.pension.toFixed(2)}</td>
                      <td className="py-2 text-slate-600">£{s.holiday.toFixed(2)}</td>
                      <td className="py-2">
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          s.isCustomOnCost 
                            ? 'bg-purple-50 text-purple-800 border border-purple-200/70' 
                            : 'bg-slate-100 text-slate-600'
                        }`}>
                          {s.basisLabel}
                        </span>
                      </td>
                      <td className="py-2 text-right font-bold text-slate-900">£{s.totalCost.toFixed(2)}</td>
                    </tr>
                  ))}
                  <tr className="border-t-2 border-slate-900 font-extrabold text-slate-900 bg-slate-50/50">
                    <td className="py-2.5">CATEGORY TOTALS</td>
                    <td className="py-2.5">{calculations.totalWeeklyHours}h</td>
                    <td className="py-2.5">-</td>
                    <td className="py-2.5">£{calculations.totalGrossWage.toFixed(2)}</td>
                    <td className="py-2.5">£{calculations.totalNi.toFixed(2)}</td>
                    <td className="py-2.5">£{calculations.totalPension.toFixed(2)}</td>
                    <td className="py-2.5">£{calculations.totalHolidayAccrual.toFixed(2)}</td>
                    <td className="py-2.5 text-[10px] text-slate-500">
                      {calculations.totalGrossWage > 0 ? `${(((calculations.totalEmployerCost - calculations.totalGrossWage) / calculations.totalGrossWage) * 100).toFixed(1)}% Avg` : '-'}
                    </td>
                    <td className="py-2.5 text-right text-purple-900 text-sm">£{calculations.totalEmployerCost.toFixed(2)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      {/* --- MODAL: 3-OPTION PDF EXPORT --- */}
      {showPdfModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-md p-6 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
              <div className="font-extrabold text-slate-900 text-base flex items-center gap-2">
                <FileText className="w-5 h-5 text-purple-600" />
                <span>Export PDF Report</span>
              </div>
              <button onClick={() => setShowPdfModal(false)} className="p-1 rounded-lg hover:bg-slate-100 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-500 mb-4">
              Choose the layout format for your exported PDF document:
            </p>

            <div className="space-y-2.5">
              <button
                onClick={() => handleExportPdf('STAFF')}
                disabled={isExportingPdf}
                className="w-full p-3.5 bg-slate-50 hover:bg-purple-50 border border-slate-200 hover:border-purple-300 rounded-2xl text-left transition flex items-center justify-between group"
              >
                <div>
                  <div className="font-bold text-slate-900 text-xs group-hover:text-purple-950">1. Staff Schedule (Clean)</div>
                  <div className="text-[11px] text-slate-400">Clean rota grid with shift times only. Ideal for WhatsApp / staff share.</div>
                </div>
                <Download className="w-4 h-4 text-slate-400 group-hover:text-purple-600 shrink-0 ml-2" />
              </button>

              <button
                onClick={() => handleExportPdf('FINANCIAL')}
                disabled={isExportingPdf}
                className="w-full p-3.5 bg-slate-50 hover:bg-purple-50 border border-slate-200 hover:border-purple-300 rounded-2xl text-left transition flex items-center justify-between group"
              >
                <div>
                  <div className="font-bold text-slate-900 text-xs group-hover:text-purple-950">2. Complete Financial Breakdown</div>
                  <div className="text-[11px] text-slate-400">Gross Takings, Net Sales, Itemized Base Pay, NI, Pension & Holiday Accrual.</div>
                </div>
                <Download className="w-4 h-4 text-slate-400 group-hover:text-purple-600 shrink-0 ml-2" />
              </button>

              <button
                onClick={() => handleExportPdf('VARIANCE_REPORT')}
                disabled={isExportingPdf}
                className="w-full p-3.5 bg-purple-50/60 hover:bg-purple-100/80 border border-purple-200 hover:border-purple-400 rounded-2xl text-left transition flex items-center justify-between group"
              >
                <div>
                  <div className="font-bold text-purple-950 text-xs flex items-center gap-1.5">
                    <GitCompare className="w-3.5 h-3.5 text-purple-700" />
                    <span>3. Financial Audit + Actual vs. Projected (2-Page PDF)</span>
                  </div>
                  <div className="text-[11px] text-purple-800/80 mt-0.5">
                    Page 1: Full financial breakdown. Page 2: Side-by-side Actual vs. Projected variance sheet.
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
          <div className="bg-white h-full w-full max-w-2xl shadow-2xl border-l border-slate-200 p-5 sm:p-6 flex flex-col animate-in slide-in-from-right duration-200">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center font-bold text-sm shadow-sm">
                  <Sliders className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-extrabold text-slate-900 text-sm">{activeVenue.venue_name} Preferences</h2>
                  <p className="text-[10px] text-slate-400 font-medium">Roster, Sub-Accounts, Breaks, Categories & Presets</p>
                </div>
              </div>
              <button onClick={() => setShowSettings(false)} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl mb-4 text-xs font-bold">
              <button
                onClick={() => setSettingsTab('STAFF')}
                className={`py-1.5 px-2.5 rounded-lg transition ${
                  settingsTab === 'STAFF' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Core Roster
              </button>

              <button
                onClick={() => setSettingsTab('COVER_POOL')}
                className={`py-1.5 px-2.5 rounded-lg transition ${
                  settingsTab === 'COVER_POOL' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Cover ({coverPoolStaff.length})
              </button>

              <button
                onClick={() => setSettingsTab('SUB_ACCOUNTS')}
                className={`py-1.5 px-2.5 rounded-lg transition ${
                  settingsTab === 'SUB_ACCOUNTS' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Loggers ({subAccounts.length})
              </button>

              <button
                onClick={() => setSettingsTab('BREAKS')}
                className={`py-1.5 px-2.5 rounded-lg transition ${
                  settingsTab === 'BREAKS' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Break Rules
              </button>

              <button
                onClick={() => setSettingsTab('AVAILABILITY')}
                className={`py-1.5 px-2.5 rounded-lg transition ${
                  settingsTab === 'AVAILABILITY' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Availability
              </button>

              <button
                onClick={() => setSettingsTab('CATEGORIES')}
                className={`py-1.5 px-2.5 rounded-lg transition ${
                  settingsTab === 'CATEGORIES' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Categories
              </button>

              <button
                onClick={() => setSettingsTab('PRESETS')}
                className={`py-1.5 px-2.5 rounded-lg transition ${
                  settingsTab === 'PRESETS' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Presets
              </button>

              <button
                onClick={() => setSettingsTab('BENCHMARKS')}
                className={`py-1.5 px-2.5 rounded-lg transition ${
                  settingsTab === 'BENCHMARKS' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Benchmarks
              </button>
            </div>

            <div className="flex-1 overflow-y-auto pr-1">
              {settingsTab === 'STAFF' && (
                <div>
                  <form onSubmit={handleAddNewStaff} className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-2xl mb-4 text-xs">
                    <div className="font-extrabold text-slate-800 mb-2 flex items-center gap-1.5">
                      <UserPlus className="w-3.5 h-3.5 text-purple-600" />
                      <span>Add Staff or Cover Worker</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mb-2.5">
                      <div>
                        <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Name</label>
                        <input
                          type="text"
                          required
                          placeholder="e.g. Stephen"
                          value={newStaffName}
                          onChange={(e) => setNewStaffName(e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-xl p-2 text-xs font-bold text-slate-800"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Phone Number</label>
                        <input
                          type="text"
                          placeholder="07..."
                          value={newStaffPhone}
                          onChange={(e) => setNewStaffPhone(e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-xl p-2 text-xs text-slate-800"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Email</label>
                        <input
                          type="email"
                          placeholder="name@email.com"
                          value={newStaffEmail}
                          onChange={(e) => setNewStaffEmail(e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-xl p-2 text-xs text-slate-800"
                        />
                      </div>
                    </div>

                    <div className="p-2.5 bg-white border border-slate-200/70 rounded-xl mb-3 flex flex-wrap items-center justify-between gap-2">
                      <label className={`flex items-center gap-2 cursor-pointer font-bold text-xs ${newStaffIsCoverOnly ? 'text-slate-400' : 'text-slate-800'}`}>
                        <input
                          type="checkbox"
                          disabled={newStaffIsCoverOnly}
                          checked={!newStaffIsCoverOnly && newStaffIsSalaried}
                          onChange={(e) => setNewStaffIsSalaried(e.target.checked)}
                          className="rounded border-slate-300 text-purple-600"
                        />
                        <span>Is this a salary role? (Excludes holiday accrual)</span>
                      </label>

                      <label className="flex items-center gap-2 cursor-pointer font-bold text-xs text-purple-900">
                        <input
                          type="checkbox"
                          checked={newStaffIsCoverOnly}
                          onChange={(e) => {
                            setNewStaffIsCoverOnly(e.target.checked);
                            if (e.target.checked) setNewStaffIsSalaried(false);
                          }}
                          className="rounded border-slate-300 text-purple-600"
                        />
                        <span>Cover Pool Only (No holiday accrual; NI above £96/wk)</span>
                      </label>
                    </div>

                    {!newStaffIsCoverOnly && newStaffIsSalaried ? (
                      <div className="grid grid-cols-2 gap-2 mb-3">
                        <div>
                          <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Annual Salary Total (£/yr)</label>
                          <input
                            type="number"
                            required
                            value={newStaffSalary}
                            onChange={(e) => setNewStaffSalary(e.target.value)}
                            className="w-full bg-white border border-slate-200 rounded-xl p-2 text-xs font-bold text-slate-800"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Contract Hours / Wk</label>
                          <input
                            type="number"
                            required
                            value={newStaffContractHours}
                            onChange={(e) => setNewStaffContractHours(e.target.value)}
                            className="w-full bg-white border border-slate-200 rounded-xl p-2 text-xs font-bold text-slate-800"
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-2 mb-3">
                        <div>
                          <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Hourly Rate (£/hr)</label>
                          <input
                            type="number"
                            step="0.05"
                            required
                            value={newStaffRate}
                            onChange={(e) => setNewStaffRate(e.target.value)}
                            className="w-full bg-white border border-slate-200 rounded-xl p-2 text-xs font-bold text-slate-800"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Standard Target Hours / Wk</label>
                          <input
                            type="number"
                            value={newStaffTargetHours}
                            onChange={(e) => setNewStaffTargetHours(e.target.value)}
                            className="w-full bg-white border border-slate-200 rounded-xl p-2 text-xs font-bold text-slate-800"
                          />
                        </div>
                      </div>
                    )}

                    {newStaffIsCoverOnly ? (
                      <div className="p-2.5 bg-sky-50/70 border border-sky-200/80 rounded-xl mb-3 text-[11px] text-sky-900 font-medium">
                        <strong>Cover Pool Rule Active:</strong> 0% holiday accrual, 0% pension. Employer NI (15%) only applies if weekly payout exceeds £96.
                      </div>
                    ) : (
                      <div className="p-2.5 bg-white border border-slate-200/70 rounded-xl mb-3">
                        <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1.5">
                          Employer On-Cost Rule / Override
                        </label>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <select
                            value={newStaffOnCostPreset}
                            onChange={(e) => setNewStaffOnCostPreset(e.target.value)}
                            className="flex-1 bg-slate-50 border border-slate-200 rounded-xl p-2 text-xs font-bold text-slate-800"
                          >
                            {ON_COST_PRESETS.map(p => (
                              <option key={p.id} value={p.id}>{p.label}</option>
                            ))}
                          </select>
                          {newStaffOnCostPreset === 'CUSTOM' && (
                            <div className="w-full sm:w-28 relative">
                              <input
                                type="number"
                                step="0.1"
                                min="0"
                                max="100"
                                required
                                value={newStaffCustomOnCost}
                                onChange={(e) => setNewStaffCustomOnCost(e.target.value)}
                                className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2 pr-6 text-xs font-bold text-slate-800"
                              />
                              <span className="absolute right-2.5 top-2 text-xs font-bold text-slate-400">%</span>
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    <button
                      type="submit"
                      className="w-full py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl transition flex items-center justify-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Save into System</span>
                    </button>
                  </form>

                  <div className="space-y-2">
                    {venueStaffList.filter(s => !s.is_cover_only).map(member => {
                      const hasOverride = member.on_cost_pct !== null && member.on_cost_pct !== undefined;
                      const ruleBadge = member.is_salaried
                        ? (hasOverride ? `Salary (${Number(member.on_cost_pct).toFixed(1)}% On-Cost, No Hol)` : 'Salary (NI + Pension, No Hol)')
                        : (hasOverride ? `Override: ${Number(member.on_cost_pct).toFixed(1)}%` : `Default (${WORKSPACE_DEFAULT_ON_COST}%)`);

                      return (
                        <div key={member.id} className="p-2.5 bg-white border border-slate-200/80 rounded-xl flex items-center justify-between text-xs">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-extrabold text-slate-900">{member.name}</span>
                              {member.is_salaried ? (
                                <span className="text-[9px] font-black px-1.5 rounded bg-purple-50 text-purple-800 border border-purple-200">
                                  Salary: £{Number(member.annual_salary).toLocaleString()}/yr ({member.contract_hours}h)
                                </span>
                              ) : (
                                <span className="text-[9px] font-semibold px-1.5 rounded bg-slate-100 text-slate-700">
                                  £{Number(member.rate).toFixed(2)}/hr
                                </span>
                              )}
                              <span className={`text-[9px] font-bold px-1.5 rounded border ${
                                hasOverride 
                                  ? 'bg-amber-50 text-amber-800 border-amber-200' 
                                  : 'bg-slate-50 text-slate-500 border-slate-200'
                              }`}>
                                {ruleBadge}
                              </span>
                            </div>
                            <div className="text-[10px] text-slate-400 mt-0.5">
                              {member.phone && <span className="mr-2">📞 {member.phone}</span>}
                              {member.email && <span>✉️ {member.email}</span>}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <button
                              onClick={() => openEditStaffModal(member)}
                              className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-lg text-[10px] flex items-center gap-1"
                            >
                              <Edit2 className="w-3 h-3" />
                              <span>Edit Pay & %</span>
                            </button>
                            <button
                              onClick={() => handlePermanentDeleteStaff(member.id, member.name)}
                              className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold rounded-lg text-[10px] flex items-center gap-1 transition"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Delete</span>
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
                  <div className="p-3 bg-sky-50/80 border border-sky-200/80 rounded-2xl">
                    <span className="font-extrabold text-sky-950 block">Available Cover Staff Directory</span>
                    <span className="text-[11px] text-sky-800">
                      Cover staff do not accrue holiday or pension, do not appear on the staff Holiday Portal, and only incur Employer NI (15%) above £96/wk.
                    </span>
                  </div>

                  {coverPoolStaff.length === 0 ? (
                    <div className="py-12 text-center text-xs text-slate-400">
                      No cover staff configured yet. Add one in Core Roster and check "Cover Pool Only".
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {coverPoolStaff.map(cover => (
                        <div key={cover.id} className="p-3 bg-white border border-slate-200/80 rounded-xl flex items-center justify-between">
                          <div>
                            <span className="font-extrabold text-slate-900 text-sm">{cover.name}</span>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              £{Number(cover.rate).toFixed(2)}/hr {cover.phone && `• 📞 ${cover.phone}`}
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              onClick={() => handleAddCoverToThisWeek(cover)}
                              className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl transition flex items-center gap-1"
                            >
                              <UserCheck className="w-3.5 h-3.5" />
                              <span>Add to {currentViewWeek.weekId}</span>
                            </button>
                            <button
                              onClick={() => handlePermanentDeleteStaff(cover.id, cover.name)}
                              className="p-1.5 hover:bg-rose-50 text-slate-400 hover:text-rose-600 rounded-lg"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {settingsTab === 'SUB_ACCOUNTS' && (
                <div className="space-y-4 text-xs">
                  <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-2xl flex items-center justify-between gap-2">
                    <div>
                      <span className="font-extrabold text-emerald-950 block">Floor Logger Sub-Accounts</span>
                      <span className="text-[11px] text-emerald-800">
                        Sub-accounts log into <strong>/subaccount</strong> and can <strong>only</strong> log actual shift hours and daily gross takings.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleCopySubAccountLink}
                      className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-xl text-[11px] flex items-center gap-1 shrink-0"
                    >
                      {copiedSubLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedSubLink ? 'Copied' : 'Copy Link'}</span>
                    </button>
                  </div>

                  <form onSubmit={handleAddSubAccount} className="p-3 bg-slate-50 border border-slate-200 rounded-xl grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
                    <div>
                      <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Name</label>
                      <input
                        type="text"
                        required
                        placeholder="Supervisor"
                        value={newSubName}
                        onChange={(e) => setNewSubName(e.target.value)}
                        className="w-full bg-white border border-slate-200 rounded-xl p-2 text-xs font-bold"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Username</label>
                      <input
                        type="text"
                        required
                        placeholder="supervisor_1"
                        value={newSubUsername}
                        onChange={(e) => setNewSubUsername(e.target.value)}
                        className="w-full bg-white border border-slate-200 rounded-xl p-2 text-xs font-bold"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Passcode</label>
                      <input
                        type="text"
                        required
                        placeholder="passcode"
                        value={newSubPasscode}
                        onChange={(e) => setNewSubPasscode(e.target.value)}
                        className="w-full bg-white border border-slate-200 rounded-xl p-2 text-xs font-bold"
                      />
                    </div>
                    <button
                      type="submit"
                      className="py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl transition"
                    >
                      Add Sub-Account
                    </button>
                  </form>

                  <div className="space-y-2">
                    {subAccounts.map((sa) => (
                      <div key={sa.id} className="p-3 bg-white border border-slate-200/80 rounded-xl flex items-center justify-between">
                        <div>
                          <span className="font-extrabold text-slate-900">{sa.name}</span>
                          <div className="text-[11px] text-slate-500 mt-0.5 font-mono">
                            @{sa.username} • PIN: <strong>{sa.passcode}</strong>
                          </div>
                        </div>
                        <button
                          onClick={() => handleDeleteSubAccount(sa.id)}
                          className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {settingsTab === 'BREAKS' && (
                <div className="space-y-4 text-xs">
                  <div className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-2xl flex items-center justify-between gap-3">
                    <div>
                      <span className="font-extrabold text-slate-900 text-sm block">Paid vs. Unpaid Break Policy</span>
                      <span className="text-[11px] text-slate-500">
                        When <strong>Unpaid</strong>, qualifying break minutes are deducted from hourly staff paid shift hours. Salaried staff retain full hours toward contract targets.
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={handleTogglePaidBreaks}
                      className={`px-3.5 py-2 rounded-xl font-extrabold text-xs border transition shrink-0 ${
                        breakRules.paid
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-amber-50 text-amber-900 border-amber-300'
                      }`}
                    >
                      {breakRules.paid ? 'Breaks Are PAID' : 'Breaks Are UNPAID'}
                    </button>
                  </div>

                  <form onSubmit={handleAddBreakTier} className="p-3 bg-white border border-slate-200 rounded-xl flex items-end gap-2">
                    <div className="flex-1">
                      <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Hours Threshold (Over X hrs)</label>
                      <input
                        type="number"
                        step="0.01"
                        min="1"
                        max="24"
                        required
                        value={newBreakMinHours}
                        onChange={(e) => setNewBreakMinHours(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2 text-xs font-bold text-slate-800"
                      />
                    </div>
                    <div className="flex-1">
                      <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Break Minutes</label>
                      <input
                        type="number"
                        min="5"
                        max="120"
                        required
                        value={newBreakMinutes}
                        onChange={(e) => setNewBreakMinutes(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2 text-xs font-bold text-slate-800"
                      />
                    </div>
                    <button
                      type="submit"
                      className="px-4 py-2 bg-slate-900 text-white font-bold rounded-xl hover:bg-slate-800 transition"
                    >
                      Add Rule
                    </button>
                  </form>

                  <div className="space-y-2">
                    {(breakRules.tiers || []).map((tier, idx) => (
                      <div key={idx} className="p-3 bg-white border border-slate-200/80 rounded-xl flex items-center justify-between">
                        <div className="flex items-center gap-2.5">
                          <Coffee className="w-4 h-4 text-amber-600" />
                          <span className="font-extrabold text-slate-900">{tier.minHours}+ hours</span>
                          <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-amber-50 text-amber-900 border border-amber-200">
                            {tier.breakMinutes} mins ({breakRules.paid ? 'Paid' : 'Unpaid'})
                          </span>
                        </div>
                        <button
                          onClick={() => handleRemoveBreakTier(idx)}
                          className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {settingsTab === 'AVAILABILITY' && (
                <div className="space-y-3 text-xs">
                  {venueStaffList.filter(s => !s.is_cover_only).length === 0 ? (
                    <div className="py-12 text-center text-slate-400">No core staff added yet.</div>
                  ) : (
                    venueStaffList.filter(s => !s.is_cover_only).map(member => (
                      <div key={member.id} className="p-3 bg-white border border-slate-200/80 rounded-xl">
                        <div className="font-extrabold text-slate-900 text-xs mb-2">{member.name}</div>
                        <div className="grid grid-cols-7 gap-1">
                          {['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map(day => {
                            const cur = member.availability ? member.availability[day] || 'FULL' : 'FULL';
                            return (
                              <div key={day} className="text-center p-1 bg-slate-50 rounded-lg border border-slate-200">
                                <span className="text-[9px] font-black uppercase text-slate-400 block mb-0.5">{day}</span>
                                <select
                                  value={cur}
                                  onChange={(e) => handleUpdateAvailability(member.id, day, e.target.value)}
                                  className="w-full text-[10px] font-bold rounded p-0.5 border bg-white text-slate-700 border-slate-200"
                                >
                                  <option value="FULL">FULL</option>
                                  <option value="AM">AM</option>
                                  <option value="PM">PM</option>
                                  <option value="NONE">OFF</option>
                                </select>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {settingsTab === 'CATEGORIES' && (
                <div className="space-y-4 text-xs">
                  <form onSubmit={handleAddCategory} className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-end gap-2">
                    <div className="flex-1">
                      <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">New Category Name</label>
                      <input
                        type="text"
                        required
                        placeholder="Create your first shift category..."
                        value={newCatLabel}
                        onChange={(e) => setNewCatLabel(e.target.value)}
                        className="w-full bg-white border border-slate-200 rounded-xl p-2 text-xs font-bold text-slate-800"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Color</label>
                      <input
                        type="color"
                        value={newCatColor}
                        onChange={(e) => setNewCatColor(e.target.value)}
                        className="h-8 w-12 rounded cursor-pointer border border-slate-200"
                      />
                    </div>
                    <button
                      type="submit"
                      className="px-4 py-2 bg-slate-900 text-white font-bold rounded-xl hover:bg-slate-800 transition"
                    >
                      Add
                    </button>
                  </form>

                  {categories.length === 0 ? (
                    <div className="py-10 text-center text-slate-400 border border-dashed border-slate-200 rounded-xl">
                      No categories configured yet. Add categories above to color-code shifts.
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
                                  className="h-7 w-10 rounded cursor-pointer border border-slate-200"
                                />
                                <input
                                  type="text"
                                  value={editCategoryLabel}
                                  onChange={(e) => setEditCategoryLabel(e.target.value)}
                                  className="flex-1 bg-slate-50 border border-slate-200 rounded-lg p-1.5 font-bold text-xs"
                                />
                                <button onClick={() => handleSaveEditCategory(cat.id)} className="p-1.5 bg-emerald-600 text-white rounded-lg">
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                                <button onClick={() => setEditingCategoryId(null)} className="p-1.5 bg-slate-100 text-slate-600 rounded-lg">
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <>
                                <div className="flex items-center gap-2.5">
                                  <span className="w-4 h-4 rounded-full" style={{ backgroundColor: cat.color }} />
                                  <span className="font-extrabold text-slate-900">{cat.label}</span>
                                </div>
                                <div className="flex items-center gap-1">
                                  <button onClick={() => handleStartEditCategory(cat)} className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg">
                                    <Edit2 className="w-3.5 h-3.5" />
                                  </button>
                                  <button onClick={() => handleRemoveCategory(cat.id)} className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg">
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
                </div>
              )}

              {settingsTab === 'PRESETS' && (
                <div className="space-y-4 text-xs">
                  <div className="p-3 bg-purple-50/60 border border-purple-200 rounded-xl flex items-center justify-between gap-2">
                    <div>
                      <span className="font-extrabold text-purple-950 block">Rota Shift Card Presentation</span>
                      <span className="text-[11px] text-purple-800">
                        Choose whether shifts on the grid display their <strong>Time Range</strong> or their <strong>Shift Label Name</strong>.
                      </span>
                    </div>
                    <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-purple-200 shrink-0 font-bold">
                      <button
                        type="button"
                        onClick={() => handleToggleShiftDisplayMode('TIME')}
                        className={`px-2.5 py-1 rounded-lg text-[11px] transition ${
                          shiftDisplayMode === 'TIME' ? 'bg-slate-900 text-white' : 'text-slate-600'
                        }`}
                      >
                        Time
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleShiftDisplayMode('LABEL')}
                        className={`px-2.5 py-1 rounded-lg text-[11px] transition ${
                          shiftDisplayMode === 'LABEL' ? 'bg-slate-900 text-white' : 'text-slate-600'
                        }`}
                      >
                        Shift Label
                      </button>
                    </div>
                  </div>

                  <form onSubmit={handleAddPreset} className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5">
                    <span className="font-extrabold text-slate-900 block">Create Shift Preset</span>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <div className="col-span-2">
                        <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Shift Label Name</label>
                        <input
                          type="text"
                          required
                          placeholder="e.g. Early Prep / Late Close"
                          value={newPresetLabel}
                          onChange={(e) => setNewPresetLabel(e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-xl p-2 text-xs font-bold text-slate-800"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Day Slot</label>
                        <select
                          value={presetDayTarget}
                          onChange={(e) => setPresetDayTarget(e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-xl p-2 text-xs font-bold text-slate-800"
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
                      <div>
                        <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Category</label>
                        <select
                          value={newPresetCategory}
                          onChange={(e) => setNewPresetCategory(e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-xl p-2 text-xs font-semibold text-slate-800"
                        >
                          <option value="">None</option>
                          {categories.map(c => (
                            <option key={c.id} value={c.id}>{c.label}</option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <QuickTimePad label="Start" value24={newPresetStart} onChange24={setNewPresetStart} />
                      <QuickTimePad label="End" value24={newPresetEnd} onChange24={setNewPresetEnd} />
                    </div>

                    <button
                      type="submit"
                      className="w-full py-2 bg-slate-900 text-white font-bold rounded-xl hover:bg-slate-800 transition"
                    >
                      Add Preset
                    </button>
                  </form>

                  <div className="space-y-2">
                    {Object.keys(presetsByDay).map(dayKey => {
                      const list = presetsByDay[dayKey] || [];
                      if (list.length === 0) return null;
                      return (
                        <div key={dayKey} className="p-3 bg-white border border-slate-200/80 rounded-xl">
                          <span className="font-extrabold text-slate-900 uppercase text-[11px] block mb-2">
                            {dayKey} Presets
                          </span>
                          <div className="space-y-1">
                            {list.map((p, idx) => {
                              const cat = getCategoryConfig(p.categoryId);
                              return (
                                <div key={idx} className="p-1.5 bg-slate-50 border border-slate-200/60 rounded-lg flex items-center justify-between text-xs">
                                  <div className="flex items-center gap-2">
                                    {p.categoryId && <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: cat.color }} />}
                                    <span className="font-bold text-slate-800">{p.label}</span>
                                    {p.start && p.end && (
                                      <span className="text-[10px] text-slate-400">
                                        ({format12Hour(p.start)} – {format12Hour(p.end)})
                                      </span>
                                    )}
                                  </div>
                                  <button
                                    onClick={() => handleRemovePreset(dayKey, idx)}
                                    className="p-1 text-slate-400 hover:text-rose-600 rounded"
                                  >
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
                </div>
              )}

              {settingsTab === 'BENCHMARKS' && (
                <div className="space-y-4 text-xs">
                  <div className="grid grid-cols-7 gap-1.5 mb-4">
                    {['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map(day => (
                      <div key={day} className="p-2 bg-slate-50 border border-slate-200/80 rounded-xl text-center">
                        <span className="text-[10px] font-black uppercase text-slate-500 block mb-1">{day}</span>
                        <div className="mb-1.5">
                          <label className="text-[9px] text-slate-400 block mb-0.5">Hours</label>
                          <input
                            type="number"
                            value={benchmarks.hours[day] ?? ''}
                            onChange={(e) => handleBenchmarkHourChange(day, e.target.value)}
                            className="w-full text-center bg-white border border-slate-200 rounded p-1 text-xs font-bold"
                          />
                        </div>
                        <div>
                          <label className="text-[9px] text-slate-400 block mb-0.5">Staff</label>
                          <input
                            type="number"
                            value={benchmarks.staffCount[day] ?? ''}
                            onChange={(e) => handleBenchmarkStaffChange(day, e.target.value)}
                            className="w-full text-center bg-white border border-slate-200 rounded p-1 text-xs font-bold"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                  <button
                    onClick={handleSaveBenchmarksToDb}
                    className="w-full py-2.5 bg-slate-900 text-white font-bold rounded-xl hover:bg-slate-800 transition"
                  >
                    Save Benchmarks
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* --- EDIT STAFF PAY & ON-COST MODAL --- */}
      {editingStaffMember && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-md p-5 sm:p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-400">Edit Staff Profile</span>
                <h3 className="font-extrabold text-slate-900 text-base">{editingStaffMember.name}</h3>
              </div>
              <button onClick={() => setEditingStaffMember(null)} className="p-1 rounded-lg hover:bg-slate-100 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditStaff} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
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
                  <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Phone</label>
                  <input
                    type="text"
                    value={editStaffPhone}
                    onChange={(e) => setEditStaffPhone(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Email</label>
                  <input
                    type="email"
                    value={editStaffEmail}
                    onChange={(e) => setEditStaffEmail(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2"
                  />
                </div>
              </div>

              {!editingStaffMember.is_cover_only && (
                <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl">
                  <label className="flex items-center gap-2 cursor-pointer font-bold text-xs text-slate-800">
                    <input
                      type="checkbox"
                      checked={editStaffIsSalaried}
                      onChange={(e) => setEditStaffIsSalaried(e.target.checked)}
                      className="rounded border-slate-300 text-purple-600"
                    />
                    <span>Is this a salary role? (Excludes holiday accrual)</span>
                  </label>
                </div>
              )}

              {!editingStaffMember.is_cover_only && editStaffIsSalaried ? (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Annual Salary (£/yr)</label>
                    <input
                      type="number"
                      required
                      value={editStaffSalary}
                      onChange={(e) => setEditStaffSalary(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2 font-bold"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Contract Hours / Wk</label>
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
                    <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Hourly Rate (£/hr)</label>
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
                    <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Target Hours / Wk</label>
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
                <div className="p-2.5 bg-purple-50/40 border border-purple-200/80 rounded-xl">
                  <label className="text-[10px] font-bold text-purple-950 uppercase block mb-1.5">
                    Employer On-Cost Rule / Override (%)
                  </label>
                  <div className="flex gap-2">
                    <select
                      value={editStaffOnCostPreset}
                      onChange={(e) => setEditStaffOnCostPreset(e.target.value)}
                      className="flex-1 bg-white border border-slate-200 rounded-xl p-2 text-xs font-bold text-slate-800"
                    >
                      {ON_COST_PRESETS.map(p => (
                        <option key={p.id} value={p.id}>{p.label}</option>
                      ))}
                    </select>
                    {editStaffOnCostPreset === 'CUSTOM' && (
                      <div className="w-24 relative">
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          max="100"
                          required
                          value={editStaffCustomOnCost}
                          onChange={(e) => setEditStaffCustomOnCost(e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-xl p-2 pr-6 text-xs font-bold text-slate-800"
                        />
                        <span className="absolute right-2.5 top-2 text-xs font-bold text-slate-400">%</span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingStaffMember(null)}
                  className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 font-bold text-slate-700 rounded-xl transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-slate-900 hover:bg-slate-800 font-bold text-white rounded-xl transition"
                >
                  Save Changes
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
                <div className="w-9 h-9 rounded-xl bg-purple-600 text-white flex items-center justify-center font-bold text-sm shadow-sm">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-extrabold text-slate-900 text-sm">Holiday Desk</h2>
                  <p className="text-[10px] text-slate-400 font-medium">
                    Click any request to jump directly to its week
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={handleCopyStaffHolidayLink}
                  className="px-2.5 py-1.5 bg-purple-50 hover:bg-purple-100 text-purple-900 border border-purple-200 rounded-xl text-[11px] font-bold transition flex items-center gap-1"
                >
                  {copiedStaffLink ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedStaffLink ? 'Link Copied' : 'Copy Staff Link'}</span>
                </button>
                <button onClick={() => setShowGmPortal(false)} className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-700">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div>
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl mb-3 text-xs font-bold">
                <button
                  onClick={() => setGmPortalTab('QUEUE')}
                  className={`py-1.5 rounded-lg transition flex items-center justify-center gap-1.5 ${
                    gmPortalTab === 'QUEUE' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <ClipboardList className="w-3.5 h-3.5" />
                  <span>Requests Queue ({holidayRequests.length})</span>
                </button>

                <button
                  onClick={() => setGmPortalTab('ACTIVITY')}
                  className={`py-1.5 rounded-lg transition flex items-center justify-center gap-1.5 ${
                    gmPortalTab === 'ACTIVITY' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Bell className="w-3.5 h-3.5 text-purple-600" />
                  <span>Activity & Alerts ({activityLogs.length})</span>
                </button>
              </div>

              {gmPortalTab === 'QUEUE' && (
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-1.5 mb-3 text-xs">
                    <div className="flex items-center gap-1 font-bold">
                      {['ALL', 'PENDING', 'APPROVED'].map(f => (
                        <button
                          key={f}
                          onClick={() => setGmFilter(f)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] transition ${
                            gmFilter === f ? 'bg-slate-900 text-white shadow-xs' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          {f}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg text-[11px] font-bold text-slate-600">
                      <button
                        onClick={() => setGmSortBy('SUBMISSION')}
                        className={`px-2 py-0.5 rounded-md transition ${
                          gmSortBy === 'SUBMISSION' ? 'bg-white text-slate-900 shadow-2xs' : 'hover:text-slate-900'
                        }`}
                      >
                        Submission Order
                      </button>
                      <button
                        onClick={() => setGmSortBy('HOLIDAY_DATE')}
                        className={`px-2 py-0.5 rounded-md transition ${
                          gmSortBy === 'HOLIDAY_DATE' ? 'bg-white text-slate-900 shadow-2xs' : 'hover:text-slate-900'
                        }`}
                      >
                        Holiday Date
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
                    {sortedAndFilteredRequests.length === 0 ? (
                      <div className="py-12 text-center text-xs text-slate-400">No requests in this view.</div>
                    ) : (
                      sortedAndFilteredRequests.map(req => {
                        const isPending = req.status === 'pending';
                        const isApproved = req.status === 'approved';

                        return (
                          <div 
                            key={req.id} 
                            className="p-3 bg-slate-50 border border-slate-200/80 rounded-2xl flex flex-col gap-1.5 text-xs hover:border-purple-300 transition cursor-pointer"
                            onClick={() => handleJumpToHolidayWeek(req.start_date)}
                          >
                            <div className="flex items-start justify-between">
                              <div>
                                <div className="flex items-center gap-2">
                                  <span className="font-black text-slate-900 text-sm">{req.staff_name}</span>
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 border border-purple-200/60">
                                    {req.total_days} {req.total_days === 1 ? 'day' : 'days'}
                                  </span>
                                  <span className="text-[10px] font-bold text-purple-600 underline">
                                    Jump to Week
                                  </span>
                                </div>
                                <div className="font-semibold text-slate-800 text-xs mt-1">
                                  {formatRange(req.start_date, req.end_date)}
                                </div>
                              </div>

                              <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${
                                isApproved ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                              }`}>
                                {req.status}
                              </span>
                            </div>

                            {req.notes && (
                              <div className="text-[11px] text-slate-600 bg-white p-2 rounded-xl border border-slate-100 italic">
                                "{req.notes}"
                              </div>
                            )}

                            {isPending && (
                              <div 
                                className="flex items-center gap-2 pt-1 border-t border-slate-200/60 mt-1" 
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  onClick={() => updateHolidayStatus(req.id, 'approved')}
                                  className="flex-1 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs transition flex items-center justify-center gap-1"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                                </button>
                                <button
                                  onClick={() => updateHolidayStatus(req.id, 'rejected')}
                                  className="flex-1 py-1.5 bg-white border border-rose-200 text-rose-700 hover:bg-rose-50 rounded-xl font-bold text-xs transition flex items-center justify-center gap-1"
                                >
                                  <XCircle className="w-3.5 h-3.5" /> Decline
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {gmPortalTab === 'ACTIVITY' && (
                <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                  {activityLogs.length === 0 ? (
                    <div className="py-12 text-center text-xs text-slate-400">No activity recorded yet.</div>
                  ) : (
                    activityLogs.map(log => (
                      <div key={log.id} className="p-2.5 bg-slate-50 border border-slate-200/70 rounded-xl text-xs flex items-start gap-2.5">
                        <div className="flex-1">
                          <div className="flex items-center justify-between">
                            <span className="font-extrabold text-slate-900">{log.staff_name}</span>
                            <span className="text-[10px] text-slate-400">
                              {new Date(log.created_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600 mt-0.5">{log.details}</p>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* --- BLACKOUT DATE LOCKER MODAL --- */}
      {showDateLocker && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-md p-5 sm:p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center font-bold text-sm shadow-sm">
                  <CalendarX2 className="w-5 h-5 text-amber-400" />
                </div>
                <div>
                  <h2 className="font-extrabold text-slate-900 text-sm">Lock Custom Dates</h2>
                  <p className="text-[10px] text-slate-400 font-medium">Prevent holiday requests on blackout dates</p>
                </div>
              </div>
              <button onClick={() => setShowDateLocker(false)} className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={addLockedDate} className="space-y-3 mb-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Date</label>
                  <input
                    type="date"
                    required
                    value={newLockDate}
                    onChange={(e) => setNewLockDate(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2 text-xs font-bold text-slate-800"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Reason / Note</label>
                  <input
                    type="text"
                    required
                    value={newLockReason}
                    onChange={(e) => setNewLockReason(e.target.value)}
                    placeholder="e.g. Hogmanay / Private Hire"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2 text-xs font-semibold text-slate-800"
                  />
                </div>
              </div>

              <button type="submit" className="w-full py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl transition flex items-center justify-center gap-1.5">
                <Lock className="w-3.5 h-3.5" />
                <span>Lock This Date</span>
              </button>
            </form>

            <div className="border-t border-slate-100 pt-3">
              <span className="text-[10px] font-bold text-slate-400 uppercase block mb-2">Locked Dates ({lockedDates.length})</span>
              <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                {lockedDates.map(l => (
                  <div key={l.date} className="p-2 bg-slate-50 border border-slate-200/80 rounded-xl flex items-center justify-between text-xs">
                    <div>
                      <span className="font-extrabold text-slate-900">{formatFriendlyDate(l.date, true)}</span>
                      <span className="text-[10px] text-slate-500 ml-2">({l.reason})</span>
                    </div>
                    <button onClick={() => removeLockedDate(l.date)} className="p-1 hover:bg-rose-50 text-slate-400 hover:text-rose-600 transition">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* --- SHIFT PRESET & 15-MIN / AM-PM PAD POPUP --- */}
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
              <button onClick={() => setActiveCell(null)} className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mb-4">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                Quick Actions & {activeCell.dayKey.toUpperCase()} Presets
              </span>
              <div className="grid grid-cols-2 gap-1.5 mt-1.5">
                <button
                  onClick={() => updateShift(activeCell.staffId, activeCell.dayKey, { label: 'Set OFF', isOff: true })}
                  className="p-2 rounded-lg border border-slate-200 text-slate-700 font-semibold hover:border-purple-300 hover:bg-purple-50/40 text-left text-xs transition"
                >
                  Set OFF
                </button>
                <button
                  onClick={() => updateShift(activeCell.staffId, activeCell.dayKey, { label: 'Paid Holiday (Accrual)', isPaidHoliday: true })}
                  className="p-2 rounded-lg border border-sky-200 bg-sky-50/70 text-sky-900 font-semibold hover:bg-sky-100 text-left text-xs transition flex items-center gap-1.5"
                >
                  <Umbrella className="w-3 h-3 text-sky-600 shrink-0" />
                  <span>Paid Holiday</span>
                </button>

                {activeCellPresets.map((preset, idx) => {
                  const cat = getCategoryConfig(preset.categoryId);
                  return (
                    <button
                      key={idx}
                      onClick={() => updateShift(activeCell.staffId, activeCell.dayKey, preset)}
                      className="p-2 rounded-lg border border-slate-200 text-slate-700 font-semibold hover:border-purple-300 hover:bg-purple-50/40 text-left text-xs transition flex items-center gap-1.5"
                    >
                      {preset.categoryId && (
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: cat.color }} />
                      )}
                      <span className="truncate">{preset.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  15-Min Shift Pad (1–12 + AM/PM)
                </span>
                {categories.length > 0 && (
                  <select
                    value={customCategory}
                    onChange={(e) => setCustomCategory(e.target.value)}
                    className="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-800"
                  >
                    {categories.map(c => (
                      <option key={c.id} value={c.id}>{c.label}</option>
                    ))}
                  </select>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <QuickTimePad label="Start" value24={customStart} onChange24={setCustomStart} />
                <QuickTimePad label="End" value24={customEnd} onChange24={setCustomEnd} />
              </div>

              <button onClick={applyCustomShift} className="w-full py-2 bg-slate-900 text-white rounded-lg font-bold text-xs hover:bg-slate-800 transition shadow-sm">
                Apply Shift ({format12Hour(customStart)} – {format12Hour(customEnd)})
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}