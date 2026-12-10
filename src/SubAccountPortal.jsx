import React, { useState, useEffect, useMemo } from 'react';
import {
  ClipboardList,
  User,
  KeyRound,
  AlertCircle,
  LogOut,
  ChevronLeft,
  ChevronRight,
  Plus,
  X,
  CloudCheck,
  Lock,
  Coffee
} from 'lucide-react';
import { supabase } from './supabase';

const DEFAULT_CATEGORIES = [
  { id: 'PREP', label: 'Morning / Prep', color: '#F59E0B', bg: '#FFFBEB', text: '#78350F' },
  { id: 'CLOSING', label: 'Closing Shift', color: '#8B5CF6', bg: '#F5F3FF', text: '#4C1D95' },
  { id: 'SWING', label: 'Mid / Swing', color: '#10B981', bg: '#ECFDF5', text: '#064E3B' },
  { id: 'COVER', label: 'Peak Cover', color: '#0EA5E9', bg: '#F0F9FF', text: '#0C4A6E' }
];

const DEFAULT_PRESETS = [
  { label: 'Set OFF', isOff: true },
  { label: '12pm – 8pm (Prep)', start: '12:00', end: '20:00', categoryId: 'PREP' },
  { label: '3pm – 1am (Close)', start: '15:00', end: '01:00', categoryId: 'CLOSING' },
  { label: '4pm – 1am (Close)', start: '16:00', end: '01:00', categoryId: 'CLOSING' },
  { label: '5pm – 1am (Close)', start: '17:00', end: '01:00', categoryId: 'CLOSING' },
  { label: '6pm – 12am (Peak)', start: '18:00', end: '00:00', categoryId: 'COVER' }
];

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
    return {
      key,
      label: key.toUpperCase(),
      date: String(d.getDate()).padStart(2, '0'),
      month: d.toLocaleString('en-GB', { month: 'short' }),
      isoDate: d.toISOString().split('T')[0]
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
  if (!shift || shift.isOff || shift.isHoliday || shift.isPaidHoliday) return 0;
  const [sH, sM] = shift.start.split(':').map(Number);
  const [eH, eM] = shift.end.split(':').map(Number);
  let startM = sH * 60 + sM;
  let endM = eH * 60 + eM;
  if (endM <= startM) endM += 24 * 60;
  return Math.round(((endM - startM) / 60) * 100) / 100;
};

export default function SubAccountPortal() {
  const [sessionUser, setSessionUser] = useState(() => {
    const saved = sessionStorage.getItem('nd_sub_user');
    return saved ? JSON.parse(saved) : null;
  });

  const [username, setUsername] = useState('');
  const [passcode, setPasscode] = useState('');
  const [authError, setAuthError] = useState('');
  const [loadingAuth, setLoadingAuth] = useState(false);

  const [activeDate, setActiveDate] = useState(() => new Date());
  const currentViewWeek = useMemo(() => getISOWeekDetails(activeDate), [activeDate]);

  const [staff, setStaff] = useState([]);
  const [grossSales, setGrossSales] = useState(BLANK_SALES);
  const [categories, setCategories] = useState(DEFAULT_CATEGORIES);
  const [presetsByDay, setPresetsByDay] = useState({ default: DEFAULT_PRESETS });
  const [isPublished, setIsPublished] = useState(false);
  const [syncStatus, setSyncStatus] = useState('synced');

  const [activeCell, setActiveCell] = useState(null);
  const [customStart, setCustomStart] = useState('16:00');
  const [customEnd, setCustomEnd] = useState('01:00');
  const [customCategory, setCustomCategory] = useState('CLOSING');

  const handleLogin = async (e) => {
    e.preventDefault();
    setAuthError('');
    if (!supabase) return;
    setLoadingAuth(true);
    try {
      const { data, error } = await supabase.rpc('verify_sub_account_login', {
        p_username: username.trim(),
        p_passcode: passcode.trim()
      });

      const row = Array.isArray(data) ? data[0] : data;
      if (error || !row) {
        setAuthError('Invalid sub-account username or passcode.');
      } else {
        sessionStorage.setItem('nd_sub_user', JSON.stringify(row));
        setSessionUser(row);
      }
    } catch {
      setAuthError('Unable to sign in right now.');
    } finally {
      setLoadingAuth(false);
    }
  };

  const handleLogout = () => {
    sessionStorage.removeItem('nd_sub_user');
    setSessionUser(null);
  };

  useEffect(() => {
    if (!sessionUser || !supabase) return;

    async function loadWeek() {
      const { data, error } = await supabase.rpc('get_sub_account_week_data', {
        p_venue_id: sessionUser.venue_id,
        p_week_id: currentViewWeek.weekId
      });

      if (error || !data) return;

      const settings = data.settings || {};
      if (settings.shift_categories) setCategories(settings.shift_categories);
      if (settings.presets_by_day) setPresetsByDay(settings.presets_by_day);

      const rota = data.rota;
      setIsPublished(rota?.status === 'published');
      setGrossSales(rota?.sales || BLANK_SALES);

      const existingShifts = {};
      (rota?.staff || []).forEach((s) => {
        existingShifts[s.id] = s.shifts;
      });

      const mergedStaff = (data.staff || [])
        .filter((m) => !m.is_cover_only || existingShifts[m.id])
        .map((m) => ({
          id: m.id,
          name: m.name,
          isCoverOnly: m.is_cover_only,
          shifts: existingShifts[m.id] || { ...BLANK_SHIFTS }
        }));

      setStaff(mergedStaff);
      setSyncStatus('synced');
    }

    loadWeek();
  }, [sessionUser, currentViewWeek.weekId]);

  const persistWeek = async (nextStaff, nextSales) => {
    if (!sessionUser || !supabase || isPublished) return;
    setSyncStatus('saving');
    const { error } = await supabase.rpc('save_sub_account_actual_rota', {
      p_venue_id: sessionUser.venue_id,
      p_week_id: currentViewWeek.weekId,
      p_staff: nextStaff,
      p_sales: nextSales
    });
    setSyncStatus(error ? 'offline' : 'synced');
  };

  const updateShift = (staffId, dayKey, shiftData) => {
    if (isPublished) return;
    const updated = staff.map((m) =>
      m.id === staffId ? { ...m, shifts: { ...m.shifts, [dayKey]: shiftData } } : m
    );
    setStaff(updated);
    persistWeek(updated, grossSales);
    setActiveCell(null);
  };

  const applyCustomShift = () => {
    if (!activeCell || isPublished) return;
    updateShift(activeCell.staffId, activeCell.dayKey, {
      start: customStart,
      end: customEnd,
      categoryId: customCategory
    });
  };

  const getCategoryConfig = (catId) =>
    categories.find((c) => c.id === catId) || categories[0] || DEFAULT_CATEGORIES[0];

  if (!sessionUser) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4 font-sans">
        <div className="w-full max-w-sm bg-white rounded-3xl p-6 sm:p-8 shadow-2xl border border-slate-100">
          <div className="flex items-center gap-3 mb-5">
            <div className="w-10 h-10 rounded-2xl bg-slate-900 text-white flex items-center justify-center shadow-md">
              <ClipboardList className="w-5 h-5 text-emerald-400" />
            </div>
            <div>
              <h1 className="text-lg font-black text-slate-900 tracking-tight">Floor Hours Logger</h1>
              <p className="text-xs font-semibold text-slate-400">Supervisor & Shift Log Sub-Account</p>
            </div>
          </div>

          {authError && (
            <div className="mb-4 p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-2 text-rose-800 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{authError}</span>
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-3 text-xs">
            <div>
              <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Sub-Account Username</label>
              <div className="relative">
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="e.g. bar_supervisor"
                  autoFocus
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl py-2.5 pl-9 pr-3 font-bold text-slate-800"
                />
                <User className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              </div>
            </div>

            <div>
              <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Passcode</label>
              <div className="relative">
                <input
                  type="password"
                  required
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="••••••••"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl py-2.5 pl-9 pr-3 font-bold text-slate-800"
                />
                <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              </div>
            </div>

            <button
              type="submit"
              disabled={loadingAuth}
              className="w-full py-3 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-bold text-xs transition mt-2"
            >
              {loadingAuth ? 'Signing in...' : 'Open Shift Log'}
            </button>
          </form>

          <div className="mt-5 pt-3 border-t border-slate-100 text-center">
            <a href="/" className="text-[11px] font-bold text-slate-400 hover:text-slate-700">
              Venue Admin / Owner Sign In →
            </a>
          </div>
        </div>
      </div>
    );
  }

  const activePresets = activeCell
    ? presetsByDay[activeCell.dayKey] || presetsByDay.default || DEFAULT_PRESETS
    : DEFAULT_PRESETS;

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-800 p-2 sm:p-4 select-none font-sans text-xs">
      {/* Sticky Top Header */}
      <div className="max-w-[1400px] mx-auto sticky top-2 z-30 bg-white/95 backdrop-blur rounded-xl shadow-sm border border-slate-200/80 p-2.5 mb-2.5 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <span className="font-black text-slate-900 text-sm">{sessionUser.venue_name}</span>
          <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900">
            Actual Hours Log ({sessionUser.sub_name})
          </span>

          <div className="flex items-center gap-1 bg-slate-100 px-2 py-0.5 rounded-lg text-xs font-bold text-slate-700">
            <button
              onClick={() => {
                const d = new Date(activeDate);
                d.setDate(d.getDate() - 7);
                setActiveDate(d);
              }}
              className="hover:text-slate-900"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span>{currentViewWeek.weekId}</span>
            <button
              onClick={() => {
                const d = new Date(activeDate);
                d.setDate(d.getDate() + 7);
                setActiveDate(d);
              }}
              className="hover:text-slate-900"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {isPublished && (
            <span className="flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
              <Lock className="w-3 h-3" /> Locked by Admin
            </span>
          )}

          {syncStatus === 'synced' && (
            <span className="flex items-center gap-1 text-[10px] font-medium text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200/60">
              <CloudCheck className="w-3 h-3" /> Saved
            </span>
          )}
        </div>

        <button
          onClick={handleLogout}
          className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-600 hover:text-rose-600 hover:bg-rose-50 font-bold text-xs flex items-center gap-1 transition"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Log Out</span>
        </button>
      </div>

      {/* Shift Logging Grid (Zero Pay / Financial Data Exposed) */}
      <div className="max-w-[1400px] mx-auto bg-white rounded-xl shadow-sm border border-slate-200/80">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50/75">
                <th className="p-2.5 w-36 min-w-[120px] text-[11px] font-semibold text-slate-500 uppercase sticky left-0 bg-slate-50/95 z-20">
                  Team
                </th>
                {currentViewWeek.daysArray.map((day) => (
                  <th key={day.key} className="p-2.5 min-w-[125px] border-l border-slate-200/60">
                    <span className="text-[10px] font-bold text-slate-400 block">{day.label}</span>
                    <span className="text-base font-extrabold text-slate-900">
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
                    <td className="p-2.5 sticky left-0 bg-white/95 z-10 border-r border-slate-200/80">
                      <div className="font-bold text-slate-900 text-xs sm:text-sm">{member.name}</div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        Logged: <strong className="text-slate-700">{Math.round(totalHrs * 10) / 10}h</strong>
                      </div>
                    </td>

                    {currentViewWeek.daysArray.map((day) => {
                      const shift = member.shifts[day.key];
                      const isOff = !shift || shift.isOff;
                      const hrs = getRawShiftHours(shift);
                      const cat = getCategoryConfig(shift?.categoryId);

                      return (
                        <td
                          key={day.key}
                          onClick={() => {
                            if (isPublished) return;
                            setActiveCell({ staffId: member.id, dayKey: day.key });
                            if (shift && !shift.isOff) {
                              setCustomStart(shift.start || '16:00');
                              setCustomEnd(shift.end || '01:00');
                              setCustomCategory(shift.categoryId || 'CLOSING');
                            }
                          }}
                          className={`p-1.5 border-l border-slate-200/60 align-top ${
                            isPublished ? 'cursor-default' : 'cursor-pointer'
                          }`}
                        >
                          {isOff ? (
                            <div className="h-11 rounded-lg border border-dashed border-slate-200 flex items-center justify-center text-slate-300 hover:border-purple-300 hover:text-purple-500 transition">
                              {!isPublished && <Plus className="w-3.5 h-3.5" />}
                            </div>
                          ) : (
                            <div
                              style={{
                                backgroundColor: cat.bg || '#F5F3FF',
                                borderLeftColor: cat.color || '#8B5CF6'
                              }}
                              className="h-11 rounded-lg p-1.5 border border-slate-200/50 border-l-[3.5px] flex flex-col justify-between shadow-2xs"
                            >
                              <div style={{ color: cat.text || '#4C1D95' }} className="font-bold text-[11px]">
                                {format12Hour(shift.start)} – {format12Hour(shift.end)}
                              </div>
                              <div className="flex items-center justify-between text-[9px] text-slate-500">
                                <span>{hrs}h</span>
                                {hrs >= 6 && <Coffee className="w-2.5 h-2.5 text-amber-600/70" />}
                              </div>
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>

            {/* Sticky Bottom Bar for Daily Hours & Gross Takings Entry */}
            <tfoot className="sticky bottom-0 z-20 border-t-2 border-slate-200 bg-slate-50/95 backdrop-blur shadow-[0_-4px_12px_rgba(15,23,42,0.05)]">
              <tr className="border-b border-slate-200/60">
                <td className="p-2 text-[10px] font-bold uppercase text-slate-500 sticky left-0 bg-slate-50">
                  Daily Logged Hours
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
                <td className="p-2 text-[10px] font-extrabold uppercase text-slate-800 sticky left-0 bg-slate-50">
                  Gross Takings (£)
                </td>
                {currentViewWeek.daysArray.map((day) => (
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
                        persistWeek(staff, updated);
                      }}
                      className="w-full text-center border rounded px-1 py-1 text-xs font-bold bg-white text-slate-900"
                    />
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Shift Selector Modal */}
      {activeCell && !isPublished && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md p-4">
            <div className="flex items-center justify-between pb-2.5 border-b border-slate-100 mb-3">
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-400">Log Actual Shift</span>
                <div className="font-extrabold text-slate-900 text-sm">
                  {staff.find((s) => s.id === activeCell.staffId)?.name} • {activeCell.dayKey.toUpperCase()}
                </div>
              </div>
              <button onClick={() => setActiveCell(null)} className="p-1 rounded-lg hover:bg-slate-100 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5 mb-4 max-h-48 overflow-y-auto">
              {activePresets
                .filter((p) => !p.isPaidHoliday)
                .map((preset, idx) => {
                  const cat = getCategoryConfig(preset.categoryId);
                  return (
                    <button
                      key={idx}
                      onClick={() => updateShift(activeCell.staffId, activeCell.dayKey, preset)}
                      className="p-2 rounded-lg border border-slate-200 text-slate-700 font-semibold hover:border-purple-300 hover:bg-purple-50/40 text-left text-xs flex items-center gap-1.5"
                    >
                      {!preset.isOff && (
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: cat.color }} />
                      )}
                      <span>{preset.label}</span>
                    </button>
                  );
                })}
            </div>

            <div className="pt-3 border-t border-slate-100">
              <div className="grid grid-cols-3 gap-2 mb-3">
                <div>
                  <label className="text-[10px] font-semibold text-slate-500">Start</label>
                  <input
                    type="time"
                    value={customStart}
                    onChange={(e) => setCustomStart(e.target.value)}
                    className="w-full mt-0.5 bg-slate-50 border border-slate-200 rounded-lg p-1.5 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-slate-500">End</label>
                  <input
                    type="time"
                    value={customEnd}
                    onChange={(e) => setCustomEnd(e.target.value)}
                    className="w-full mt-0.5 bg-slate-50 border border-slate-200 rounded-lg p-1.5 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-slate-500">Role</label>
                  <select
                    value={customCategory}
                    onChange={(e) => setCustomCategory(e.target.value)}
                    className="w-full mt-0.5 bg-slate-50 border border-slate-200 rounded-lg p-1.5 text-xs font-semibold"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>{c.label}</option>
                    ))}
                  </select>
                </div>
              </div>
              <button
                onClick={applyCustomShift}
                className="w-full py-2 bg-slate-900 text-white rounded-lg font-bold text-xs hover:bg-slate-800"
              >
                Save Shift
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}