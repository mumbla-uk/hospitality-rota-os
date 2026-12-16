import React, { useState, useEffect, useMemo } from 'react';
import {
  KeyRound,
  AlertCircle,
  LogOut,
  ChevronLeft,
  ChevronRight,
  Plus,
  X,
  CloudCheck,
  Lock,
  Plane,
  Send,
  Building2
} from 'lucide-react';
import { supabase } from './supabase';

const BLANK_SHIFTS = {
  mon: { isOff: true },
  tue: { isOff: true },
  wed: { isOff: true },
  thu: { isOff: true },
  fri: { isOff: true },
  sat: { isOff: true },
  sun: { isOff: true }
};

const BLANK_SALES = { mon: 0, tue: 0, wed: 0, thu: 0, fri: 0, sat: 0, sun: 0 };
const MINUTE_STEPS = ['00', '15', '30', '45'];
const HOURS_12 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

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
      isoDate: toLocalISODate(d)
    };
  });

  return { year, weekNum, weekId: `${year}-W${String(weekNum).padStart(2, '0')}`, daysArray };
}

const format12Hour = (timeStr) => {
  if (!timeStr) return '';
  const [hStr, mStr] = timeStr.split(':');
  let h = parseInt(hStr, 10);
  const ampm = h >= 12 ? 'pm' : 'am';
  h = h % 12 || 12;
  return `${h}${mStr !== '00' ? `:${mStr}` : ''}${ampm}`;
};

const getRawShiftHours = (shift) => {
  if (!shift || shift.isOff || shift.isHoliday || shift.isPaidHoliday || shift.isUnpaidLeave || shift.isSsp || shift.isGhost || !shift.start || !shift.end) return 0;
  const [sH, sM] = shift.start.split(':').map(Number);
  const [eH, eM] = shift.end.split(':').map(Number);
  let startM = sH * 60 + sM;
  let endM = eH * 60 + eM;
  if (endM <= startM) endM += 24 * 60;
  return Math.round(((endM - startM) / 60) * 100) / 100;
};

function QuickTimePad({ label, value24, onChange24 }) {
  const parts = parse24hToParts(value24);

  return (
    <div className="p-2.5 bg-slate-50 border border-slate-200/80 rounded-xl">
      <div className="flex items-center justify-between mb-2">
        <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
          {label}: <strong className="text-slate-900">{format12Hour(value24)}</strong>
        </span>

        <div className="inline-grid grid-cols-2 bg-slate-200/80 p-0.5 rounded-lg text-[10px] font-black">
          <button
            type="button"
            onClick={() => onChange24(timeTo24h(parts.hour12, parts.minute, 'AM'))}
            className={`px-2 py-0.5 rounded-md ${parts.period === 'AM' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'}`}
          >
            AM
          </button>
          <button
            type="button"
            onClick={() => onChange24(timeTo24h(parts.hour12, parts.minute, 'PM'))}
            className={`px-2 py-0.5 rounded-md ${parts.period === 'PM' ? 'bg-slate-900 text-white shadow-2xs' : 'text-slate-500'}`}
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
            onClick={() => onChange24(timeTo24h(h, parts.minute, parts.period))}
            className={`py-1 rounded-md text-[11px] font-bold border ${
              parts.hour12 === h ? 'bg-purple-600 text-white border-purple-600' : 'bg-white text-slate-700 border-slate-200'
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
            onClick={() => onChange24(timeTo24h(parts.hour12, m, parts.period))}
            className={`py-1 rounded-md text-[11px] font-extrabold border ${
              parts.minute === m ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200'
            }`}
          >
            :{m}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function SubAccountPortal() {
  const venueSlug = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('venue')?.trim() || '';
  }, []);

  const [venueMeta, setVenueMeta] = useState(null);
  const [venueLoading, setVenueLoading] = useState(true);
  const [invalidVenue, setInvalidVenue] = useState(false);

  const sessionKey = `nd_pin_session_${venueSlug}`;
  const [sessionUser, setSessionUser] = useState(() => {
    if (!venueSlug) return null;
    const saved = sessionStorage.getItem(sessionKey);
    return saved ? JSON.parse(saved) : null;
  });

  const [pinInput, setPinInput] = useState('');
  const [authError, setAuthError] = useState('');
  const [loadingAuth, setLoadingAuth] = useState(false);

  const [activeDate, setActiveDate] = useState(() => new Date());
  const currentViewWeek = useMemo(() => getISOWeekDetails(activeDate), [activeDate]);

  const [staff, setStaff] = useState([]);
  const [grossSales, setGrossSales] = useState(BLANK_SALES);
  const [categories, setCategories] = useState([]);
  const [presetsByDay, setPresetsByDay] = useState({ default: [] });
  const [shiftDisplayMode, setShiftDisplayMode] = useState('TIME');
  const [isActualLocked, setIsActualLocked] = useState(false);
  const [hasPublishedProjected, setHasPublishedProjected] = useState(false);
  const [syncStatus, setSyncStatus] = useState('synced');

  const [showHolidayDrawer, setShowHolidayDrawer] = useState(false);
  const [holStart, setHolStart] = useState('');
  const [holEnd, setHolEnd] = useState('');
  const [holNotes, setHolNotes] = useState('');
  const [myHolidays, setMyHolidays] = useState([]);

  const [activeCell, setActiveCell] = useState(null);
  const [customStart, setCustomStart] = useState('16:00');
  const [customEnd, setCustomEnd] = useState('01:00');
  const [customCategory, setCustomCategory] = useState('');

  const isAdminPin = sessionUser?.access_role === 'admin';

  useEffect(() => {
    async function loadVenue() {
      if (!venueSlug || !supabase) {
        setInvalidVenue(true);
        setVenueLoading(false);
        return;
      }

      const { data, error } = await supabase.rpc('get_public_venue_config_by_slug', {
        p_slug: venueSlug
      });

      if (error || !data || data.status === 'suspended') {
        setInvalidVenue(true);
      } else {
        setVenueMeta(data);
        setInvalidVenue(false);
      }
      setVenueLoading(false);
    }

    loadVenue();
  }, [venueSlug]);

  const handlePinLogin = async (e) => {
    e.preventDefault();
    setAuthError('');
    if (!venueMeta || !supabase) return;

    const cleanPin = pinInput.replace(/\D/g, '').slice(0, 4);
    if (cleanPin.length !== 4) {
      setAuthError('Enter your 4-digit PIN.');
      return;
    }

    setLoadingAuth(true);
    try {
      const { data, error } = await supabase.rpc('verify_staff_pin', {
        p_venue_id: venueMeta.id,
        p_pin: cleanPin
      });

      const row = Array.isArray(data) ? data[0] : data;
      if (error || !row) {
        setAuthError('Incorrect 4-digit PIN for this venue.');
      } else {
        const enriched = { ...row, pin_code: cleanPin };
        sessionStorage.setItem(sessionKey, JSON.stringify(enriched));
        setSessionUser(enriched);
        setPinInput('');
      }
    } catch {
      setAuthError('Unable to verify PIN right now.');
    } finally {
      setLoadingAuth(false);
    }
  };

  const handleLogout = () => {
    sessionStorage.removeItem(sessionKey);
    setSessionUser(null);
  };

  const loadWeekAndHolidays = async () => {
    if (!sessionUser || !supabase) return;

    const { data, error } = await supabase.rpc('get_pin_portal_week_data', {
      p_venue_id: sessionUser.venue_id,
      p_pin: sessionUser.pin_code,
      p_week_id: currentViewWeek.weekId
    });

    if (error || !data) return;

    const settings = data.settings || {};
    setCategories(settings.shift_categories || []);
    setPresetsByDay(settings.presets_by_day || { default: [] });
    if (settings.shift_display_mode) setShiftDisplayMode(settings.shift_display_mode);

    const actualRota = data.actual;
    const pubProjRota = data.published_projected;

    setIsActualLocked(actualRota?.status === 'published');
    setHasPublishedProjected(Boolean(pubProjRota));
    setGrossSales(actualRota?.sales || BLANK_SALES);

    const actualShiftsMap = {};
    (actualRota?.staff || []).forEach((s) => {
      actualShiftsMap[s.id] = s.shifts || {};
    });

    const projectedShiftsMap = {};
    (pubProjRota?.staff || []).forEach((s) => {
      projectedShiftsMap[s.id] = s.shifts || {};
    });

    const daysKeys = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

    const mergedStaff = (data.staff || [])
      .filter((m) => !m.is_cover_only || actualShiftsMap[m.id] || projectedShiftsMap[m.id])
      .map((m) => {
        const shiftsObj = {};
        daysKeys.forEach((dk) => {
          const actS = actualShiftsMap[m.id]?.[dk];
          const projS = projectedShiftsMap[m.id]?.[dk];

          if (isAdminPin) {
            if (actS && !actS.isGhost) {
              shiftsObj[dk] = actS;
            } else if (projS && !projS.isOff && !projS.isPaidHoliday) {
              shiftsObj[dk] = { ...projS, isGhost: true };
            } else {
              shiftsObj[dk] = { isOff: true };
            }
          } else {
            if (pubProjRota && projS) {
              shiftsObj[dk] = projS;
            } else {
              shiftsObj[dk] = { isOff: true };
            }
          }
        });

        return {
          id: m.id,
          name: m.name,
          isCoverOnly: m.is_cover_only,
          shifts: shiftsObj
        };
      });

    setStaff(mergedStaff);

    const { data: holData } = await supabase.rpc('get_holiday_portal_data', {
      p_venue_id: sessionUser.venue_id
    });
    if (holData?.requests) {
      setMyHolidays(holData.requests.filter((r) => r.staff_id === sessionUser.staff_id));
    }
    setSyncStatus('synced');
  };

  useEffect(() => {
    if (!sessionUser) return;
    loadWeekAndHolidays();
  }, [sessionUser, currentViewWeek.weekId]);

  const updateShift = async (staffId, dayKey, shiftData) => {
    if (!isAdminPin || isActualLocked || !sessionUser || !supabase) return;
    const confirmedShift = { ...shiftData, isGhost: false };
    const targetMember = staff.find((m) => m.id === staffId);

    const updated = staff.map((m) =>
      m.id === staffId ? { ...m, shifts: { ...m.shifts, [dayKey]: confirmedShift } } : m
    );
    setStaff(updated);
    setActiveCell(null);
    setSyncStatus('saving');

    // Atomic single-shift patch so desktop and mobile edits never overwrite each other
    const { error } = await supabase.rpc('patch_rota_shift', {
      p_venue_id: sessionUser.venue_id,
      p_week_id: currentViewWeek.weekId,
      p_mode: 'actual',
      p_staff_id: staffId,
      p_staff_name: targetMember?.name || '',
      p_day_key: dayKey,
      p_shift: confirmedShift,
      p_pin: sessionUser.pin_code
    });
    setSyncStatus(error ? 'offline' : 'synced');
  };

  const handleGrossSalesChange = async (dayKey, rawVal) => {
    if (!isAdminPin || isActualLocked || !sessionUser || !supabase) return;
    const updated = { ...grossSales, [dayKey]: rawVal };
    setGrossSales(updated);
    setSyncStatus('saving');

    const { error } = await supabase.rpc('patch_rota_sales', {
      p_venue_id: sessionUser.venue_id,
      p_week_id: currentViewWeek.weekId,
      p_mode: 'actual',
      p_day_key: dayKey,
      p_amount: Number(rawVal) || 0,
      p_pin: sessionUser.pin_code
    });
    setSyncStatus(error ? 'offline' : 'synced');
  };

  const applyCustomShift = () => {
    if (!activeCell || !isAdminPin || isActualLocked) return;
    updateShift(activeCell.staffId, activeCell.dayKey, {
      start: customStart,
      end: customEnd,
      categoryId: customCategory || 'DEFAULT'
    });
  };

  const handleSubmitHoliday = async (e) => {
    e.preventDefault();
    if (!holStart || !sessionUser || !supabase) return;
    const finalEnd = holEnd || holStart;

    const alreadyExists = myHolidays.some(
      (r) => r.status !== 'rejected' && holStart <= r.end_date && finalEnd >= r.start_date
    );
    if (alreadyExists) {
      alert('You already have a pending or approved holiday request covering one or more of those dates.');
      return;
    }

    const days = Math.max(1, Math.round((parseLocalDate(finalEnd) - parseLocalDate(holStart)) / 86400000) + 1);

    const { error } = await supabase.rpc('submit_staff_holiday_pin', {
      p_venue_id: sessionUser.venue_id,
      p_staff_id: sessionUser.staff_id,
      p_pin: sessionUser.pin_code,
      p_start_date: holStart,
      p_end_date: finalEnd,
      p_total_days: days,
      p_notes: holNotes.trim() || ''
    });

    if (error) {
      alert(error.message);
      return;
    }

    setHolStart('');
    setHolEnd('');
    setHolNotes('');
    loadWeekAndHolidays();
  };

  const getCategoryConfig = (catId) =>
    categories.find((c) => c.id === catId) || { color: '#3B82F6', bg: '#EFF6FF', text: '#1E3A8A' };

  const getShiftText = (shift) => {
    if (!shift) return '';
    if (shift.isUnpaidLeave) return 'Unpaid Leave';
    if (shift.isSsp) return 'SSP 🤒';
    if (shift.isPaidHoliday) return 'Paid Holiday';
    if (shiftDisplayMode === 'LABEL' && shift.label) return shift.label;
    return `${format12Hour(shift.start)} – ${format12Hour(shift.end)}`;
  };

  if (venueLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4 text-xs font-bold text-slate-400">
        Loading venue...
      </div>
    );
  }

  if (invalidVenue || !venueMeta) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4 font-sans">
        <div className="w-full max-w-sm bg-white rounded-3xl p-6 shadow-2xl border border-slate-200 text-center">
          <Building2 className="w-10 h-10 text-rose-500 mx-auto mb-2" />
          <h1 className="text-base font-extrabold text-slate-900">Invalid Venue Link</h1>
          <p className="text-xs text-slate-500 mt-1">
            Use the exact <code className="text-purple-700">/userlogin?venue=...</code> link provided by your venue admin.
          </p>
        </div>
      </div>
    );
  }

  if (!sessionUser) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4 font-sans">
        <div className="w-full max-w-xs bg-white rounded-3xl p-6 shadow-2xl border border-slate-100">
          <div className="flex items-center gap-2.5 mb-5">
            <div className="w-10 h-10 rounded-2xl bg-slate-900 text-white flex items-center justify-center shadow-md">
              <KeyRound className="w-5 h-5 text-purple-400" />
            </div>
            <div>
              <h1 className="text-base font-black text-slate-900 tracking-tight">{venueMeta.venue_name}</h1>
              <p className="text-[11px] font-semibold text-slate-400">Enter your 4-digit PIN</p>
            </div>
          </div>

          {authError && (
            <div className="mb-3 p-2.5 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-2 text-rose-800 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{authError}</span>
            </div>
          )}

          <form onSubmit={handlePinLogin} className="space-y-3">
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              required
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="••••"
              autoFocus
              className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 text-center text-xl font-black tracking-[0.5em] text-slate-900"
            />
            <button
              type="submit"
              disabled={loadingAuth}
              className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-bold text-xs transition"
            >
              {loadingAuth ? 'Verifying...' : 'Sign In'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const activePresets = activeCell
    ? presetsByDay[activeCell.dayKey] || presetsByDay.default || []
    : [];

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-800 p-2 sm:p-4 select-none font-sans text-xs">
      <div className="max-w-[1400px] mx-auto sticky top-1 sm:top-2 z-40 bg-white/95 backdrop-blur rounded-xl shadow-sm border border-slate-200/80 p-2.5 mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="font-black text-slate-900 text-sm">{sessionUser.venue_name}</span>
          <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
            isAdminPin ? 'bg-purple-100 text-purple-900' : 'bg-slate-100 text-slate-700'
          }`}>
            {sessionUser.staff_name} • {isAdminPin ? 'Hours Logger' : 'Published Rota'}
          </span>

          <div className="flex items-center gap-1 bg-slate-100 px-2 py-0.5 rounded-lg text-xs font-bold text-slate-700">
            <button
              onClick={() => {
                const d = new Date(activeDate.getFullYear(), activeDate.getMonth(), activeDate.getDate() - 7);
                setActiveDate(d);
              }}
              className="hover:text-slate-900"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span>{currentViewWeek.weekId}</span>
            <button
              onClick={() => {
                const d = new Date(activeDate.getFullYear(), activeDate.getMonth(), activeDate.getDate() + 7);
                setActiveDate(d);
              }}
              className="hover:text-slate-900"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {syncStatus === 'synced' && isAdminPin && (
            <span className="hidden sm:flex items-center gap-1 text-[10px] font-medium text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded">
              <CloudCheck className="w-3 h-3" /> Saved
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setShowHolidayDrawer(true)}
            className="px-2.5 py-1.5 rounded-lg bg-purple-50 text-purple-900 border border-purple-200 font-bold text-xs flex items-center gap-1"
          >
            <Plane className="w-3.5 h-3.5 text-purple-600" />
            <span>Holiday</span>
          </button>

          <button
            onClick={handleLogout}
            className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:text-rose-600 hover:bg-rose-50 transition"
            title="Sign out"
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {!isAdminPin && !hasPublishedProjected && (
        <div className="max-w-[1400px] mx-auto mb-2.5 p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 font-semibold flex items-center gap-2">
          <Lock className="w-4 h-4 text-amber-600 shrink-0" />
          <span>The rota for <strong>{currentViewWeek.weekId}</strong> has not been published yet.</span>
        </div>
      )}

      {isAdminPin && hasPublishedProjected && (
        <div className="max-w-[1400px] mx-auto mb-2.5 p-2.5 bg-slate-100 border border-slate-200 rounded-xl text-[11px] text-slate-600 font-medium">
          <strong>Tip:</strong> Light grey tiles show the published projected rota as a guide and do not count toward actual hours until you tap and save them.
        </div>
      )}

      <div className="max-w-[1400px] mx-auto bg-white rounded-xl shadow-sm border border-slate-200/80">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50">
                <th className="p-2 w-28 min-w-[96px] text-[10px] font-bold text-slate-500 uppercase sticky left-0 bg-slate-50 z-20 border-r border-slate-200/80">
                  Team
                </th>
                {currentViewWeek.daysArray.map((day) => (
                  <th key={day.key} className="p-2 min-w-[100px] border-l border-slate-200/60">
                    <span className="text-[10px] font-bold text-slate-400 block">{day.label}</span>
                    <span className="text-sm font-extrabold text-slate-900">
                      {day.date} <span className="text-[10px] font-normal text-slate-400">{day.month}</span>
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {staff.map((member) => {
                const totalHrs = currentViewWeek.daysArray.reduce(
                  (acc, d) => acc + getRawShiftHours(member.shifts[d.key]),
                  0
                );
                return (
                  <tr key={member.id} className="hover:bg-slate-50/40">
                    <td className="p-2 sticky left-0 bg-white z-10 border-r border-slate-200/80">
                      <div className="font-bold text-slate-900 text-xs truncate">{member.name}</div>
                      <div className="text-[10px] text-slate-400">
                        <strong className="text-slate-700">{Math.round(totalHrs * 10) / 10}h</strong>
                      </div>
                    </td>

                    {currentViewWeek.daysArray.map((day) => {
                      const shift = member.shifts[day.key];
                      const isOff = !shift || shift.isOff;
                      const isGhost = Boolean(shift?.isGhost);
                      const cat = getCategoryConfig(shift?.categoryId);
                      const canEdit = isAdminPin && !isActualLocked;

                      return (
                        <td
                          key={day.key}
                          onClick={() => {
                            if (!canEdit) return;
                            setActiveCell({ staffId: member.id, dayKey: day.key });
                            if (shift && !shift.isOff) {
                              setCustomStart(shift.start || '16:00');
                              setCustomEnd(shift.end || '01:00');
                              setCustomCategory(shift.categoryId || 'DEFAULT');
                            } else {
                              setCustomCategory('DEFAULT');
                            }
                          }}
                          className={`p-1 border-l border-slate-200/60 align-top ${
                            canEdit ? 'cursor-pointer' : 'cursor-default'
                          }`}
                        >
                          {isOff ? (
                            <div className="h-9 rounded-lg border border-dashed border-slate-200 flex items-center justify-center text-slate-300">
                              {canEdit && <Plus className="w-3 h-3" />}
                            </div>
                          ) : isGhost ? (
                            <div
                              className="h-9 rounded-lg px-2 bg-slate-100/90 border border-dashed border-slate-300 text-slate-400 flex items-center justify-between"
                              title="Projected shift suggestion — tap to confirm or edit actual hours"
                            >
                              <span className="font-semibold text-[10px] truncate">{getShiftText(shift)}</span>
                              <span className="text-[8px] uppercase font-bold tracking-tighter">Proj</span>
                            </div>
                          ) : (
                            <div
                              style={{
                                backgroundColor: cat.bg,
                                borderLeftColor: cat.color,
                                color: cat.text
                              }}
                              className="h-9 rounded-lg px-2 border border-slate-200/50 border-l-[3px] flex items-center font-bold text-[10px] truncate"
                            >
                              {getShiftText(shift)}
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>

            {isAdminPin && (
              <tfoot className="sticky bottom-0 z-20 border-t-2 border-slate-200 bg-slate-50">
                <tr className="border-b border-slate-200/60">
                  <td className="p-2 text-[10px] font-bold uppercase text-slate-500 sticky left-0 bg-slate-50 z-20 border-r border-slate-200/80">
                    Actual Hrs
                  </td>
                  {currentViewWeek.daysArray.map((day) => {
                    const dayTotal = staff.reduce(
                      (acc, m) => acc + getRawShiftHours(m.shifts[day.key]),
                      0
                    );
                    return (
                      <td key={day.key} className="p-2 border-l border-slate-200/60 text-center font-bold text-slate-900">
                        {Math.round(dayTotal * 10) / 10}h
                      </td>
                    );
                  })}
                </tr>
                <tr>
                  <td className="p-2 text-[10px] font-extrabold uppercase text-slate-800 sticky left-0 bg-slate-50 z-20 border-r border-slate-200/80">
                    Gross (£)
                  </td>
                  {currentViewWeek.daysArray.map((day) => (
                    <td key={day.key} className="p-1 border-l border-slate-200/60">
                      <input
                        type="number"
                        step="50"
                        disabled={isActualLocked}
                        value={grossSales[day.key] || ''}
                        placeholder="0"
                        onChange={(e) => handleGrossSalesChange(day.key, e.target.value)}
                        className="w-full text-center border rounded px-1 py-1 text-xs font-bold bg-white text-slate-900 disabled:bg-slate-100"
                      />
                    </td>
                  ))}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {activeCell && isAdminPin && !isActualLocked && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg p-4 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-2.5 border-b border-slate-100 mb-3">
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-400">Confirm Actual Hours</span>
                <div className="font-extrabold text-slate-900 text-sm">
                  {staff.find((s) => s.id === activeCell.staffId)?.name} • {activeCell.dayKey.toUpperCase()}
                </div>
              </div>
              <button onClick={() => setActiveCell(null)} className="p-1 rounded-lg hover:bg-slate-100 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 mb-3">
              <button
                onClick={() => updateShift(activeCell.staffId, activeCell.dayKey, { label: 'Set OFF', isOff: true })}
                className="p-2 rounded-lg border border-slate-200 bg-slate-50 text-slate-800 font-bold text-xs"
              >
                Set OFF
              </button>
              <button
                onClick={() => updateShift(activeCell.staffId, activeCell.dayKey, { label: 'Paid Holiday', isPaidHoliday: true })}
                className="p-2 rounded-lg border border-sky-200 bg-sky-50 text-sky-900 font-bold text-xs"
              >
                Paid Holiday
              </button>
              <button
                onClick={() => updateShift(activeCell.staffId, activeCell.dayKey, { label: 'Unpaid Leave', isUnpaidLeave: true })}
                className="p-2 rounded-lg border border-slate-300 bg-slate-100 text-slate-800 font-bold text-xs"
              >
                Unpaid Leave
              </button>
              <button
                onClick={() => updateShift(activeCell.staffId, activeCell.dayKey, { label: 'SSP 🤒', isSsp: true })}
                className="p-2 rounded-lg border border-rose-200 bg-rose-50 text-rose-900 font-bold text-xs"
              >
                SSP 🤒
              </button>
            </div>

            {activePresets.length > 0 && (
              <div className="grid grid-cols-2 gap-1.5 mb-3 max-h-32 overflow-y-auto">
                {activePresets.map((preset, idx) => (
                  <button
                    key={idx}
                    onClick={() => updateShift(activeCell.staffId, activeCell.dayKey, preset)}
                    className="p-2 rounded-lg border border-slate-200 text-slate-700 font-semibold hover:border-blue-300 text-left text-xs truncate"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            )}

            <div className="pt-3 border-t border-slate-100 space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <QuickTimePad label="Start" value24={customStart} onChange24={setCustomStart} />
                <QuickTimePad label="End" value24={customEnd} onChange24={setCustomEnd} />
              </div>

              <button
                onClick={applyCustomShift}
                className="w-full py-2.5 bg-slate-900 text-white rounded-xl font-bold text-xs hover:bg-slate-800"
              >
                Save Final Hours ({format12Hour(customStart)} – {format12Hour(customEnd)})
              </button>
            </div>
          </div>
        </div>
      )}

      {showHolidayDrawer && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-sm p-5">
            <div className="flex items-center justify-between pb-2.5 border-b border-slate-100 mb-3">
              <div className="font-extrabold text-slate-900 text-sm">Holiday — {sessionUser.staff_name}</div>
              <button onClick={() => setShowHolidayDrawer(false)} className="p-1 rounded-lg hover:bg-slate-100 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitHoliday} className="space-y-2.5 text-xs mb-4">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase block mb-0.5">Start</label>
                  <input
                    type="date"
                    required
                    value={holStart}
                    onChange={(e) => setHolStart(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2 font-bold"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase block mb-0.5">End</label>
                  <input
                    type="date"
                    value={holEnd}
                    onChange={(e) => setHolEnd(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2 font-bold"
                  />
                </div>
              </div>
              <input
                type="text"
                value={holNotes}
                onChange={(e) => setHolNotes(e.target.value)}
                placeholder="Optional note..."
                className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2"
              />
              <button type="submit" className="w-full py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl font-bold flex items-center justify-center gap-1.5">
                <Send className="w-3.5 h-3.5" />
                <span>Request Holiday</span>
              </button>
            </form>

            <div className="space-y-1.5 max-h-40 overflow-y-auto">
              {myHolidays.map((h) => (
                <div key={h.id} className="p-2 bg-slate-50 border border-slate-200/70 rounded-xl flex items-center justify-between text-[11px]">
                  <span className="font-bold text-slate-800">{h.start_date} → {h.end_date}</span>
                  <span className="uppercase font-extrabold text-[10px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                    {h.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}