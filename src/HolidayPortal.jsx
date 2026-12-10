import React, { useState, useEffect, useMemo } from 'react';
import { 
  CheckCircle2, 
  Send, 
  AlertCircle, 
  History, 
  PlusCircle, 
  ChevronLeft, 
  ChevronRight, 
  Info, 
  Lock, 
  Trash2, 
  Edit3, 
  X,
  Building2,
  Users,
  KeyRound
} from 'lucide-react';
import { supabase } from './supabase';

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June", 
  "July", "August", "September", "October", "November", "December"
];

const DEFAULT_HOLIDAY_RULES = {
  maxPerDay: 2,
  allowConsecutiveWeekends: false,
  leadTimeShortDays: 7,
  leadTimeLongDays: 14
};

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
  if (!endStr || startStr === endStr) {
    return formatFriendlyDate(startStr, true);
  }
  return `${formatFriendlyDate(startStr, true)} → ${formatFriendlyDate(endStr, true)}`;
}

function getISOWeekId(dateObj) {
  const target = new Date(dateObj.valueOf());
  const dayNr = (dateObj.getDay() + 6) % 7;
  target.setDate(target.getDate() - dayNr + 3);
  const firstThursday = target.valueOf();
  target.setMonth(0, 1);
  if (target.getDay() !== 4) target.setMonth(0, 1 + ((4 - target.getDay()) + 7) % 7);
  const weekNum = 1 + Math.ceil((firstThursday - target) / 604800000);
  const year = new Date(firstThursday).getFullYear();
  return `${year}-W${String(weekNum).padStart(2, '0')}`;
}

export default function HolidayPortal() {
  const venueSlug = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('venue')?.trim() || '';
  }, []);

  const [venueInfo, setVenueInfo] = useState(null);
  const [holidayRules, setHolidayRules] = useState(DEFAULT_HOLIDAY_RULES);
  const [venueLoading, setVenueLoading] = useState(true);
  const [invalidLink, setInvalidLink] = useState(false);

  const userKey = `nd_staff_user_${venueSlug}`;
  const [activeStaff, setActiveStaff] = useState(() => {
    if (!venueSlug) return null;
    const saved = sessionStorage.getItem(userKey);
    return saved ? JSON.parse(saved) : null;
  });

  // PIN prompt after selecting name
  const [pendingStaffCandidate, setPendingStaffCandidate] = useState(null);
  const [pinEntry, setPinEntry] = useState('');
  const [pinError, setPinError] = useState('');
  const [verifyingPin, setVerifyingPin] = useState(false);

  const [staffMembers, setStaffMembers] = useState([]);
  const [staffTab, setStaffTab] = useState('REQUEST');

  const [calendarViewDate, setCalendarViewDate] = useState(new Date());
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [selectingStep, setSelectingStep] = useState('START');
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState(false);
  const [formError, setFormError] = useState('');

  const [editingRequest, setEditingRequest] = useState(null);
  const [editStartDate, setEditStartDate] = useState('');
  const [editEndDate, setEditEndDate] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  const [allRequests, setAllRequests] = useState([]);
  const [publishedWeeks, setPublishedWeeks] = useState([]);
  const [lockedDates, setLockedDates] = useState([]);
  const [loadingRequests, setLoadingRequests] = useState(false);

  useEffect(() => {
    async function loadVenue() {
      if (!venueSlug || !supabase) {
        setInvalidLink(true);
        setVenueLoading(false);
        return;
      }

      setVenueLoading(true);
      const { data, error } = await supabase.rpc('get_public_venue_config_by_slug', {
        p_slug: venueSlug
      });

      if (error || !data || data.status === 'suspended') {
        setInvalidLink(true);
      } else {
        setVenueInfo(data);
        setHolidayRules({
          ...DEFAULT_HOLIDAY_RULES,
          ...(data.holiday_rules || {})
        });
        setInvalidLink(false);
      }
      setVenueLoading(false);
    }

    loadVenue();
  }, [venueSlug]);

  const fetchAppData = async () => {
    if (!supabase || !venueInfo) return;
    setLoadingRequests(true);
    try {
      const vId = venueInfo.id;

      const { data: dbStaff } = await supabase
        .from('venue_staff')
        .select('id, name, is_cover_only, is_active')
        .eq('venue_id', vId)
        .eq('is_active', true)
        .eq('is_cover_only', false)
        .order('display_order', { ascending: true });

      const activeCoreStaff = dbStaff || [];
      setStaffMembers(activeCoreStaff);
      const activeIds = new Set(activeCoreStaff.map(s => s.id.toLowerCase()));

      if (activeStaff && !activeIds.has(activeStaff.id.toLowerCase())) {
        sessionStorage.removeItem(userKey);
        setActiveStaff(null);
      }

      const { data: reqs } = await supabase
        .from('holiday_requests')
        .select('*')
        .eq('venue_id', vId)
        .order('created_at', { ascending: true });

      if (reqs) {
        setAllRequests(reqs.filter(r => activeIds.has(r.staff_id.toLowerCase())));
      }

      const { data: rotas } = await supabase
        .from('rotas')
        .select('week_id, status')
        .eq('venue_id', vId)
        .eq('status', 'published');
      if (rotas) {
        setPublishedWeeks(rotas.map(r => r.week_id));
      }

      const { data: locks } = await supabase
        .from('locked_dates')
        .select('*')
        .eq('venue_id', vId);
      if (locks) setLockedDates(locks);
    } catch (err) {
      console.error('Error fetching data:', err);
    } finally {
      setLoadingRequests(false);
    }
  };

  useEffect(() => {
    if (!venueInfo) return;
    fetchAppData();

    if (!supabase) return;
    const channel = supabase
      .channel(`realtime_holiday_portal_${venueInfo.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'holiday_requests' }, () => fetchAppData())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'venue_staff' }, () => fetchAppData())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rotas' }, () => fetchAppData())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'locked_dates' }, () => fetchAppData())
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [venueInfo]);

  const handleVerifyStaffPin = async (e) => {
    e.preventDefault();
    if (!pendingStaffCandidate || !venueInfo || !supabase) return;
    setPinError('');
    const cleanPin = pinEntry.replace(/\D/g, '').slice(0, 4);
    if (cleanPin.length !== 4) {
      setPinError('Enter your 4-digit PIN.');
      return;
    }

    setVerifyingPin(true);
    try {
      const { data: isValid } = await supabase.rpc('verify_specific_staff_pin', {
        p_venue_id: venueInfo.id,
        p_staff_id: pendingStaffCandidate.id,
        p_pin: cleanPin
      });

      if (!isValid) {
        setPinError('Incorrect 4-digit PIN.');
      } else {
        setActiveStaff(pendingStaffCandidate);
        sessionStorage.setItem(userKey, JSON.stringify(pendingStaffCandidate));
        setPendingStaffCandidate(null);
        setPinEntry('');
        setSubmitSuccess(false);
        setFormError('');
      }
    } catch {
      setPinError('Could not verify PIN.');
    } finally {
      setVerifyingPin(false);
    }
  };

  const handleSwitchUser = () => {
    sessionStorage.removeItem(userKey);
    setActiveStaff(null);
    setPendingStaffCandidate(null);
    setPinEntry('');
    setPinError('');
    setSubmitSuccess(false);
    setFormError('');
  };

  const isDatePublished = (isoDateStr) => {
    if (!isoDateStr) return false;
    const [y, m, d] = isoDateStr.split('-').map(Number);
    const dateObj = new Date(y, m - 1, d);
    const weekId = getISOWeekId(dateObj);
    return publishedWeeks.includes(weekId);
  };

  const isDateBlackout = (isoDateStr) => {
    return lockedDates.some(l => l.date === isoDateStr);
  };

  const isMyExistingHolidayDate = (isoDateStr, ignoreReqId = null) => {
    if (!activeStaff || !isoDateStr) return false;
    return allRequests.some(
      (req) =>
        req.staff_id === activeStaff.id &&
        req.id !== ignoreReqId &&
        req.status !== 'rejected' &&
        isoDateStr >= req.start_date &&
        isoDateStr <= req.end_date
    );
  };

  const getDemandForDate = (isoDateStr) => {
    const overlapping = allRequests.filter(req => {
      if (req.status === 'rejected') return false;
      return isoDateStr >= req.start_date && isoDateStr <= req.end_date;
    });
    return overlapping.length;
  };

  const maxRedThreshold = Math.max(1, Number(holidayRules.maxPerDay) || 2);

  const calendarDays = useMemo(() => {
    const year = calendarViewDate.getFullYear();
    const month = calendarViewDate.getMonth();

    const firstDayOfMonth = new Date(year, month, 1);
    const lastDayOfMonth = new Date(year, month + 1, 0);

    let startDayIndex = firstDayOfMonth.getDay() - 1;
    if (startDayIndex === -1) startDayIndex = 6;

    const days = [];

    const prevMonthLastDay = new Date(year, month, 0).getDate();
    for (let i = startDayIndex - 1; i >= 0; i--) {
      days.push({
        dayNumber: prevMonthLastDay - i,
        isCurrentMonth: false,
        isoDate: null
      });
    }

    for (let d = 1; d <= lastDayOfMonth.getDate(); d++) {
      const monthStr = String(month + 1).padStart(2, '0');
      const dayStr = String(d).padStart(2, '0');
      const isoDate = `${year}-${monthStr}-${dayStr}`;
      const demandCount = getDemandForDate(isoDate);
      const isPublished = isDatePublished(isoDate);
      const isBlackout = isDateBlackout(isoDate);
      const isAlreadyMine = isMyExistingHolidayDate(isoDate);

      days.push({
        dayNumber: d,
        isCurrentMonth: true,
        isoDate,
        demandCount,
        isPublished,
        isBlackout,
        isAlreadyMine
      });
    }

    const totalSlots = days.length <= 35 ? 35 : 42;
    const remaining = totalSlots - days.length;
    for (let i = 1; i <= remaining; i++) {
      days.push({
        dayNumber: i,
        isCurrentMonth: false,
        isoDate: null
      });
    }

    return days;
  }, [calendarViewDate, allRequests, publishedWeeks, lockedDates, activeStaff]);

  const handleDayClick = (cell) => {
    if (!cell.isoDate) return;
    setSubmitSuccess(false);
    setFormError('');

    if (cell.isAlreadyMine) {
      setFormError(`You already have a pending or approved request on ${formatFriendlyDate(cell.isoDate)}. Edit or delete it in "My Requests".`);
      return;
    }

    if (cell.isPublished) {
      setFormError(`Rota for ${formatFriendlyDate(cell.isoDate)} is published. Please arrange a shift swap directly.`);
      return;
    }

    if (cell.isBlackout) {
      const bObj = lockedDates.find(l => l.date === cell.isoDate);
      setFormError(`Date locked by management: ${bObj?.reason || 'Blackout date'}. Holiday requests not accepted.`);
      return;
    }

    if (selectingStep === 'START' || !startDate || (startDate && endDate)) {
      setStartDate(cell.isoDate);
      setEndDate('');
      setSelectingStep('END');
    } else if (selectingStep === 'END') {
      if (cell.isoDate < startDate) {
        setStartDate(cell.isoDate);
        setEndDate('');
        setSelectingStep('END');
      } else {
        setEndDate(cell.isoDate);
        setSelectingStep('START');
      }
    }
  };

  const calculatedDays = useMemo(() => {
    if (!startDate) return 0;
    if (!endDate) return 1;
    const start = new Date(startDate);
    const end = new Date(endDate);
    const diff = end - start;
    if (diff < 0) return 0;
    return Math.ceil(diff / (1000 * 60 * 60 * 24)) + 1;
  }, [startDate, endDate]);

  const rangeDemandPeak = useMemo(() => {
    if (!startDate) return 0;
    const end = endDate || startDate;
    let maxDemand = 0;
    const cur = new Date(startDate);
    const stop = new Date(end);

    while (cur <= stop) {
      const iso = cur.toISOString().split('T')[0];
      const count = getDemandForDate(iso);
      if (count > maxDemand) maxDemand = count;
      cur.setDate(cur.getDate() + 1);
    }
    return maxDemand;
  }, [startDate, endDate, allRequests]);

  const checkConsecutiveWeekendViolation = (candidateStart, candidateEnd, ignoreReqId = null) => {
    if (holidayRules.allowConsecutiveWeekends) return false;
    if (!activeStaff) return false;

    let touchesWeekend = false;
    const cur = new Date(candidateStart);
    const stop = new Date(candidateEnd);

    while (cur <= stop) {
      const dayOfWeek = cur.getDay();
      if (dayOfWeek === 5 || dayOfWeek === 6) {
        touchesWeekend = true;
        break;
      }
      cur.setDate(cur.getDate() + 1);
    }

    if (!touchesWeekend) return false;

    const diffDaysTotal = Math.ceil((stop - new Date(candidateStart)) / (1000 * 60 * 60 * 24)) + 1;
    if (diffDaysTotal >= 7) return false;

    const existingWeekendDates = [];
    allRequests
      .filter(r => r.staff_id === activeStaff.id && r.status !== 'rejected' && r.id !== ignoreReqId)
      .forEach(r => {
        const rc = new Date(r.start_date);
        const rstop = new Date(r.end_date);
        while (rc <= rstop) {
          if (rc.getDay() === 5 || rc.getDay() === 6) {
            existingWeekendDates.push(new Date(rc));
          }
          rc.setDate(rc.getDate() + 1);
        }
      });

    const testCur = new Date(candidateStart);
    while (testCur <= stop) {
      if (testCur.getDay() === 5 || testCur.getDay() === 6) {
        for (const existDate of existingWeekendDates) {
          const diffDays = Math.abs(Math.round((testCur - existDate) / (1000 * 60 * 60 * 24)));
          if (diffDays >= 5 && diffDays <= 9) {
            return true;
          }
        }
      }
      testCur.setDate(testCur.getDate() + 1);
    }

    return false;
  };

  const validateLeadTime = (candidateStart, totalDaysCount) => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const [y, m, d] = candidateStart.split('-').map(Number);
    const reqStart = new Date(y, m - 1, d);
    const daysNotice = Math.floor((reqStart - today) / (1000 * 60 * 60 * 24));

    const requiredLead =
      totalDaysCount >= 6
        ? Number(holidayRules.leadTimeLongDays ?? 14)
        : Number(holidayRules.leadTimeShortDays ?? 7);

    if (daysNotice < requiredLead) {
      return `Requests of ${totalDaysCount >= 6 ? '1 week+' : '1–5 days'} require at least ${requiredLead} days' notice.`;
    }
    return null;
  };

  const handleRequestSubmit = async (e) => {
    e.preventDefault();
    setFormError('');
    setSubmitSuccess(false);

    if (!activeStaff || !venueInfo) return;
    if (!startDate) {
      setFormError('Please select your requested dates on the calendar.');
      return;
    }

    const finalEnd = endDate || startDate;

    const leadErr = validateLeadTime(startDate, calculatedDays);
    if (leadErr) {
      setFormError(leadErr);
      return;
    }

    let walk = new Date(startDate);
    const stop = new Date(finalEnd);
    while (walk <= stop) {
      const iso = walk.toISOString().split('T')[0];
      if (isMyExistingHolidayDate(iso)) {
        setFormError(`You already have an active request covering ${formatFriendlyDate(iso)}.`);
        return;
      }
      if (isDatePublished(iso)) {
        setFormError(`Cannot request leave: Rota covering ${formatFriendlyDate(iso)} is already published.`);
        return;
      }
      if (isDateBlackout(iso)) {
        setFormError(`Date ${formatFriendlyDate(iso)} is locked by management.`);
        return;
      }
      walk.setDate(walk.getDate() + 1);
    }

    if (checkConsecutiveWeekendViolation(startDate, finalEnd)) {
      setFormError('Consecutive standalone weekend requests (Fridays/Saturdays) are restricted. Please speak to management directly.');
      return;
    }

    setIsSubmitting(true);
    try {
      if (supabase) {
        const { error } = await supabase.from('holiday_requests').insert({
          venue_id: venueInfo.id,
          staff_id: activeStaff.id,
          staff_name: activeStaff.name,
          start_date: startDate,
          end_date: finalEnd,
          total_days: calculatedDays,
          notes: notes.trim() || null,
          status: 'pending'
        });

        if (error) throw error;

        await supabase.from('holiday_activity_log').insert({
          venue_id: venueInfo.id,
          staff_id: activeStaff.id,
          staff_name: activeStaff.name,
          action: 'SUBMITTED',
          details: `Requested holiday for ${formatRange(startDate, finalEnd)} (${calculatedDays}d)`,
          target_date: startDate
        });
      }

      setSubmitSuccess(true);
      setStartDate('');
      setEndDate('');
      setNotes('');
      setSelectingStep('START');
      fetchAppData();
    } catch (err) {
      console.error('Submission failed:', err);
      setFormError('Failed to send request. Check your connection.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteRequest = async (req) => {
    if (!window.confirm(`Cancel your holiday request for ${formatRange(req.start_date, req.end_date)}?`)) {
      return;
    }

    try {
      if (supabase && venueInfo) {
        await supabase.from('holiday_requests').delete().eq('id', req.id);
        await supabase.from('holiday_activity_log').insert({
          venue_id: venueInfo.id,
          staff_id: activeStaff.id,
          staff_name: activeStaff.name,
          action: 'DELETED',
          details: `Cancelled holiday request for ${formatRange(req.start_date, req.end_date)}`,
          target_date: req.start_date
        });
      }
      fetchAppData();
    } catch (err) {
      console.error('Delete failed:', err);
    }
  };

  const openEditModal = (req) => {
    setEditingRequest(req);
    setEditStartDate(req.start_date);
    setEditEndDate(req.end_date);
    setEditNotes(req.notes || '');
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editingRequest || !supabase || !venueInfo) return;

    const start = new Date(editStartDate);
    const end = new Date(editEndDate);
    const daysCount = Math.ceil((end - start) / (1000 * 60 * 60 * 24)) + 1;
    if (daysCount <= 0) {
      alert('Return date must be on or after start date.');
      return;
    }

    const leadErr = validateLeadTime(editStartDate, daysCount);
    if (leadErr) {
      alert(leadErr);
      return;
    }

    let walk = new Date(editStartDate);
    while (walk <= end) {
      const iso = walk.toISOString().split('T')[0];
      if (isMyExistingHolidayDate(iso, editingRequest.id)) {
        alert(`You already have another request covering ${formatFriendlyDate(iso)}.`);
        return;
      }
      walk.setDate(walk.getDate() + 1);
    }

    if (checkConsecutiveWeekendViolation(editStartDate, editEndDate, editingRequest.id)) {
      alert('Consecutive weekend requests are restricted. Speak directly to management.');
      return;
    }

    setIsSavingEdit(true);
    try {
      const { error } = await supabase.from('holiday_requests').update({
        start_date: editStartDate,
        end_date: editEndDate,
        total_days: daysCount,
        notes: editNotes.trim() || null,
        status: 'pending'
      }).eq('id', editingRequest.id);

      if (!error) {
        await supabase.from('holiday_activity_log').insert({
          venue_id: venueInfo.id,
          staff_id: activeStaff.id,
          staff_name: activeStaff.name,
          action: 'EDITED',
          details: `Updated request to ${formatRange(editStartDate, editEndDate)} (${daysCount}d)`,
          target_date: editStartDate
        });
      }

      setEditingRequest(null);
      fetchAppData();
    } catch (err) {
      console.error('Edit error:', err);
    } finally {
      setIsSavingEdit(false);
    }
  };

  const myRequests = useMemo(() => {
    if (!activeStaff) return [];
    return allRequests
      .filter(r => r.staff_id === activeStaff.id)
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  }, [allRequests, activeStaff]);

  if (venueLoading) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4 text-xs font-bold text-slate-400">
        Loading venue calendar...
      </div>
    );
  }

  if (invalidLink || !venueInfo) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4 font-sans">
        <div className="w-full max-w-sm bg-white rounded-3xl p-6 sm:p-8 shadow-2xl border border-slate-200 text-center">
          <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto mb-3">
            <Building2 className="w-6 h-6" />
          </div>
          <h1 className="text-base font-extrabold text-slate-900">Invalid or Missing Venue Link</h1>
          <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
            Use the exact unique holiday link provided by your manager.
          </p>
        </div>
      </div>
    );
  }

  const venueInitials = (venueInfo.venue_name || 'ND').slice(0, 2).toUpperCase();

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-800 p-3 sm:p-4 font-sans flex flex-col items-center justify-center selection:bg-purple-100">
      {!activeStaff ? (
        <div className="w-full max-w-sm bg-white rounded-3xl p-6 sm:p-8 shadow-xl border border-slate-200/80">
          <div className="flex items-center gap-3 mb-5 pb-3 border-b border-slate-100">
            <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center font-black text-sm shadow-sm">
              {venueInitials}
            </div>
            <div>
              <h1 className="text-base font-extrabold text-slate-900">{venueInfo.venue_name}</h1>
              <p className="text-xs text-slate-400 font-medium">
                {pendingStaffCandidate ? `Enter 4-digit PIN for ${pendingStaffCandidate.name}` : 'Select your name'}
              </p>
            </div>
          </div>

          {pendingStaffCandidate ? (
            <form onSubmit={handleVerifyStaffPin} className="space-y-3">
              {pinError && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-2 text-rose-800 text-xs">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>{pinError}</span>
                </div>
              )}

              <div className="relative">
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  required
                  value={pinEntry}
                  onChange={(e) => setPinEntry(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="••••"
                  autoFocus
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 text-center text-xl font-black tracking-[0.5em] text-slate-900"
                />
                <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPendingStaffCandidate(null);
                    setPinEntry('');
                    setPinError('');
                  }}
                  className="flex-1 py-2.5 bg-slate-100 text-slate-700 font-bold rounded-xl text-xs"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={verifyingPin}
                  className="flex-1 py-2.5 bg-slate-900 text-white font-bold rounded-xl text-xs"
                >
                  {verifyingPin ? 'Checking...' : 'Unlock'}
                </button>
              </div>
            </form>
          ) : staffMembers.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">
              No active core staff members configured in {venueInfo.venue_name}.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2 max-h-[380px] overflow-y-auto pr-1">
              {staffMembers.map(member => (
                <button
                  key={member.id}
                  onClick={() => {
                    setPendingStaffCandidate(member);
                    setPinEntry('');
                    setPinError('');
                  }}
                  className="w-full p-3.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-purple-50 hover:border-purple-300 text-left transition flex items-center justify-between group"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 group-hover:border-purple-300 flex items-center justify-center font-bold text-xs text-slate-700 group-hover:text-purple-700 transition">
                      {member.name.slice(0, 2).toUpperCase()}
                    </div>
                    <span className="font-extrabold text-slate-800 text-xs sm:text-sm group-hover:text-purple-950">
                      {member.name}
                    </span>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-purple-600 group-hover:translate-x-0.5 transition" />
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="w-full max-w-md bg-white rounded-3xl p-5 sm:p-6 shadow-xl border border-slate-200/80">
          <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-purple-600 text-white flex items-center justify-center font-bold text-xs shadow-xs">
                {activeStaff.name.slice(0, 2).toUpperCase()}
              </div>
              <div>
                <h1 className="font-extrabold text-slate-900 text-sm leading-tight">{activeStaff.name}</h1>
                <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">{venueInfo.venue_name} • Holiday Desk</p>
              </div>
            </div>

            <button
              onClick={handleSwitchUser}
              className="px-2.5 py-1 text-[11px] font-bold text-slate-600 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 transition flex items-center gap-1"
            >
              <Users className="w-3 h-3" />
              <span>Switch</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl mb-4 text-xs font-bold">
            <button
              onClick={() => setStaffTab('REQUEST')}
              className={`py-2 rounded-lg transition flex items-center justify-center gap-1.5 ${
                staffTab === 'REQUEST' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <PlusCircle className="w-3.5 h-3.5" />
              <span>Book Holiday</span>
            </button>

            <button
              onClick={() => setStaffTab('HISTORY')}
              className={`py-2 rounded-lg transition flex items-center justify-center gap-1.5 ${
                staffTab === 'HISTORY' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>My Requests ({myRequests.length})</span>
            </button>
          </div>

          {staffTab === 'REQUEST' && (
            <div>
              {submitSuccess && (
                <div className="mb-3.5 p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex items-start gap-2.5 text-emerald-800 text-xs">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 mt-0.5" />
                  <div>
                    <div className="font-bold">Request Submitted</div>
                    <div>Your dates have been sent to management.</div>
                  </div>
                </div>
              )}

              {formError && (
                <div className="mb-3.5 p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-2 text-rose-800 text-xs">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="flex items-center justify-between mb-2">
                <span className="font-extrabold text-slate-900 text-sm">
                  {MONTH_NAMES[calendarViewDate.getMonth()]} {calendarViewDate.getFullYear()}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setCalendarViewDate(new Date(calendarViewDate.getFullYear(), calendarViewDate.getMonth() - 1, 1))}
                    className="p-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setCalendarViewDate(new Date(calendarViewDate.getFullYear(), calendarViewDate.getMonth() + 1, 1))}
                    className="p-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Amber always starts at 1 person; Red is driven by venue maxPerDay */}
              <div className="flex items-center justify-between py-1 px-1.5 bg-slate-50 rounded-lg mb-2 text-[10px] text-slate-500 font-medium border border-slate-100">
                <div className="flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-slate-300"></span>
                  <span>Clear</span>
                </div>
                <div className="flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-amber-500"></span>
                  <span>1+ Off</span>
                </div>
                <div className="flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-rose-500"></span>
                  <span>{maxRedThreshold}+ Off (Max)</span>
                </div>
                <div className="flex items-center gap-1 text-slate-400">
                  <Lock className="w-2.5 h-2.5 text-slate-400" />
                  <span>Locked</span>
                </div>
              </div>

              <div className="grid grid-cols-7 gap-1 text-center text-xs mb-3">
                {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((day, idx) => (
                  <div key={idx} className="text-[10px] font-bold text-slate-400 py-0.5">
                    {day}
                  </div>
                ))}

                {calendarDays.map((cell, index) => {
                  if (!cell.isCurrentMonth) {
                    return (
                      <div key={index} className="h-9 rounded-lg border border-transparent text-slate-200 flex items-center justify-center text-[11px]">
                        {cell.dayNumber}
                      </div>
                    );
                  }

                  const isStart = startDate && cell.isoDate === startDate;
                  const isEnd = endDate && cell.isoDate === endDate;
                  const isInRange = startDate && endDate && cell.isoDate >= startDate && cell.isoDate <= endDate;
                  const isSingleSelected = startDate && !endDate && cell.isoDate === startDate;

                  const isHeavy = cell.demandCount >= maxRedThreshold;
                  const isTight = cell.demandCount >= 1 && !isHeavy;
                  const isLocked = cell.isPublished || cell.isBlackout || cell.isAlreadyMine;

                  return (
                    <button
                      key={index}
                      type="button"
                      onClick={() => handleDayClick(cell)}
                      className={`h-9 rounded-lg border transition relative flex flex-col items-center justify-center text-[11px] font-bold ${
                        cell.isAlreadyMine
                          ? 'bg-purple-100 text-purple-800 border-purple-300 cursor-not-allowed'
                          : isLocked
                          ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                          : isStart || isEnd || isSingleSelected
                          ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                          : isInRange
                          ? 'bg-purple-100 text-purple-950 border-purple-200'
                          : isHeavy
                          ? 'bg-rose-50 text-rose-900 border-rose-200/80 hover:bg-rose-100'
                          : isTight
                          ? 'bg-amber-50 text-amber-900 border-amber-200/80 hover:bg-amber-100'
                          : 'bg-white text-slate-700 border-slate-200/70 hover:border-purple-300 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-0.5">
                        <span>{cell.dayNumber}</span>
                        {(cell.isPublished || cell.isBlackout) && <Lock className="w-2.5 h-2.5 text-slate-400" />}
                      </div>

                      {!isInRange && !isStart && !isEnd && !isLocked && (
                        <div className="flex gap-0.5 absolute bottom-1">
                          {isHeavy && <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>}
                          {isTight && <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>

              {startDate && (
                <div className={`p-2.5 rounded-xl border text-xs mb-3.5 flex items-start gap-2 ${
                  rangeDemandPeak >= maxRedThreshold
                    ? 'bg-rose-50/80 border-rose-200 text-rose-900' 
                    : rangeDemandPeak >= 1 
                    ? 'bg-amber-50/80 border-amber-200 text-amber-900' 
                    : 'bg-emerald-50/80 border-emerald-200 text-emerald-900'
                }`}>
                  <Info className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="flex-1">
                    <div className="font-extrabold flex items-center justify-between">
                      <span>{formatRange(startDate, endDate)}</span>
                      <span>{calculatedDays} {calculatedDays === 1 ? 'day' : 'days'}</span>
                    </div>
                    <div className="text-[11px] mt-0.5">
                      {rangeDemandPeak >= maxRedThreshold && `At or above venue cap (${maxRedThreshold}+ off). Approval unlikely without cover.`}
                      {rangeDemandPeak >= 1 && rangeDemandPeak < maxRedThreshold && "Overlaps with existing scheduled leave; balance required."}
                      {rangeDemandPeak === 0 && "Dates look open and clear across the team."}
                    </div>
                  </div>
                </div>
              )}

              <form onSubmit={handleRequestSubmit} className="space-y-3 text-xs">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                    Reason / Cover Notes (Optional)
                  </label>
                  <textarea
                    rows="2"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="e.g. Gig, wedding, shift swap arranged..."
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs font-medium text-slate-800"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting || !startDate}
                  className="w-full py-3 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-bold text-xs transition flex items-center justify-center gap-2 shadow-sm disabled:opacity-40"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{isSubmitting ? 'Sending...' : 'Submit Request'}</span>
                </button>
              </form>
            </div>
          )}

          {staffTab === 'HISTORY' && (
            <div>
              {loadingRequests ? (
                <div className="py-8 text-center text-xs text-slate-400">Loading your requests...</div>
              ) : myRequests.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400">
                  No holiday requests submitted yet.
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
                  {myRequests.map(req => {
                    const isApproved = req.status === 'approved';
                    const isRejected = req.status === 'rejected';

                    return (
                      <div
                        key={req.id}
                        className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-2xl flex flex-col gap-2 text-xs"
                      >
                        <div className="flex items-start justify-between">
                          <div>
                            <div className="font-extrabold text-slate-900 text-xs">
                              {formatRange(req.start_date, req.end_date)}
                            </div>
                            <div className="text-[10px] text-slate-400 font-medium mt-0.5">
                              {req.total_days} {req.total_days === 1 ? 'day' : 'days'} • Submitted {new Date(req.created_at).toLocaleDateString('en-GB')}
                            </div>
                          </div>

                          <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${
                            isApproved ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' :
                            isRejected ? 'bg-rose-100 text-rose-800 border border-rose-200' :
                            'bg-amber-100 text-amber-800 border border-amber-200'
                          }`}>
                            {req.status}
                          </span>
                        </div>

                        {req.notes && (
                          <div className="text-[11px] text-slate-600 bg-white p-2 rounded-xl border border-slate-100 italic">
                            "{req.notes}"
                          </div>
                        )}

                        <div className="flex items-center gap-2 pt-2 border-t border-slate-200/60 mt-0.5">
                          <button
                            onClick={() => openEditModal(req)}
                            className="flex-1 py-1.5 bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 font-bold rounded-xl transition flex items-center justify-center gap-1.5 text-[11px]"
                          >
                            <Edit3 className="w-3.5 h-3.5 text-purple-600" />
                            <span>Edit</span>
                          </button>
                          <button
                            onClick={() => handleDeleteRequest(req)}
                            className="py-1.5 px-3 bg-white border border-rose-200 hover:bg-rose-50 text-rose-600 font-bold rounded-xl transition flex items-center justify-center gap-1 text-[11px]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* --- EDIT MODAL --- */}
      {editingRequest && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-sm p-5">
            <div className="flex items-center justify-between pb-2.5 border-b border-slate-100 mb-3">
              <div className="font-extrabold text-slate-900 text-sm">Edit Holiday Request</div>
              <button onClick={() => setEditingRequest(null)} className="p-1 rounded-lg text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-3 text-xs">
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">First Day Off</label>
                <input
                  type="date"
                  required
                  value={editStartDate}
                  onChange={(e) => setEditStartDate(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2 font-bold"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Last Day Off</label>
                <input
                  type="date"
                  required
                  value={editEndDate}
                  onChange={(e) => setEditEndDate(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2 font-bold"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Notes</label>
                <textarea
                  rows="2"
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingRequest(null)}
                  className="flex-1 py-2 bg-slate-100 font-bold text-slate-700 rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingEdit}
                  className="flex-1 py-2 bg-purple-600 font-bold text-white rounded-xl"
                >
                  {isSavingEdit ? 'Saving...' : 'Update'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}