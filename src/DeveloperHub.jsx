import React, { useState, useEffect } from 'react';
import {
  Building2,
  ShieldAlert,
  Users,
  CheckCircle2,
  Ban,
  KeyRound,
  ExternalLink,
  RefreshCw,
  Megaphone,
  Trash2,
  Copy,
  Check,
  Search
} from 'lucide-react';
import { supabase } from './supabase';

export default function DeveloperHub({ onImpersonateVenue }) {
  const [authChecking, setAuthChecking] = useState(true);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);

  const [venues, setVenues] = useState([]);
  const [staffCounts, setStaffCounts] = useState({});
  const [announcements, setAnnouncements] = useState([]);
  const [newAnnouncement, setNewAnnouncement] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [copiedSlug, setCopiedSlug] = useState(null);

  const fetchAllPlatformData = async () => {
    if (!supabase) return;
    setLoading(true);
    try {
      const { data: vData } = await supabase
        .from('venues')
        .select('*')
        .order('created_at', { ascending: false });
      if (vData) setVenues(vData);

      const { data: sData } = await supabase
        .from('venue_staff')
        .select('venue_id, id');
      if (sData) {
        const counts = {};
        sData.forEach((row) => {
          counts[row.venue_id] = (counts[row.venue_id] || 0) + 1;
        });
        setStaffCounts(counts);
      }

      const { data: aData } = await supabase
        .from('system_announcements')
        .select('*')
        .order('created_at', { ascending: false });
      if (aData) setAnnouncements(aData);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    async function verifySuperAdmin() {
      if (!supabase) {
        setAuthChecking(false);
        return;
      }

      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.user) {
        setIsSuperAdmin(false);
        setAuthChecking(false);
        return;
      }

      const { data: adminRow } = await supabase
        .from('venues')
        .select('id, is_super_admin')
        .eq('owner_id', session.user.id)
        .eq('is_super_admin', true)
        .maybeSingle();

      if (adminRow) {
        setIsSuperAdmin(true);
        await fetchAllPlatformData();
      } else {
        setIsSuperAdmin(false);
      }
      setAuthChecking(false);
    }

    verifySuperAdmin();
  }, []);

  const handleToggleStatus = async (venue) => {
    const nextStatus = venue.status === 'suspended' ? 'active' : 'suspended';
    await supabase.from('venues').update({ status: nextStatus }).eq('id', venue.id);
    fetchAllPlatformData();
  };

  const handleChangePlan = async (venueId, newPlan) => {
    await supabase.from('venues').update({ plan: newPlan }).eq('id', venueId);
    fetchAllPlatformData();
  };

  const handleResetStaffPasscode = async (venue) => {
    const newCode = prompt(`Set new Staff Holiday Passcode for ${venue.venue_name}:`, venue.staff_passcode || 'swandog');
    if (!newCode) return;
    await supabase.from('venues').update({ staff_passcode: newCode.trim() }).eq('id', venue.id);
    fetchAllPlatformData();
  };

  const handlePostAnnouncement = async (e) => {
    e.preventDefault();
    if (!newAnnouncement.trim() || !supabase) return;
    await supabase.from('system_announcements').insert({
      message: newAnnouncement.trim(),
      is_active: true
    });
    setNewAnnouncement('');
    fetchAllPlatformData();
  };

  const handleDeleteAnnouncement = async (id) => {
    await supabase.from('system_announcements').delete().eq('id', id);
    fetchAllPlatformData();
  };

  const copyHolidayUrl = (slug) => {
    const url = `${window.location.origin}/holidays?venue=${slug}`;
    navigator.clipboard.writeText(url);
    setCopiedSlug(slug);
    setTimeout(() => setCopiedSlug(null), 2000);
  };

  if (authChecking) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4 text-xs font-bold text-slate-400">
        Verifying super-admin access...
      </div>
    );
  }

  if (!isSuperAdmin) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4 font-sans">
        <div className="w-full max-w-sm bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 text-white shadow-2xl text-center">
          <div className="w-11 h-11 rounded-2xl bg-rose-950 border border-rose-800 flex items-center justify-center mx-auto mb-3">
            <ShieldAlert className="w-5 h-5 text-rose-400" />
          </div>
          <h1 className="text-lg font-black tracking-tight">Developer Access Required</h1>
          <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
            Sign in on the main app with your super-admin account first, then return to <code className="text-purple-300">/admin</code>.
          </p>
          <a
            href="/"
            className="inline-block mt-5 px-4 py-2.5 bg-purple-600 hover:bg-purple-700 rounded-xl font-bold text-xs transition"
          >
            Go to Sign In
          </a>
        </div>
      </div>
    );
  }

  const filteredVenues = venues.filter((v) => {
    const q = searchQuery.toLowerCase();
    return (
      (v.venue_name || '').toLowerCase().includes(q) ||
      (v.email || '').toLowerCase().includes(q) ||
      (v.username || '').toLowerCase().includes(q) ||
      (v.first_name || '').toLowerCase().includes(q) ||
      (v.last_name || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-800 p-4 sm:p-6 font-sans">
      <div className="max-w-6xl mx-auto space-y-5">
        <div className="bg-slate-900 text-white rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4 shadow-lg">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-purple-600 flex items-center justify-center font-black">
              DEV
            </div>
            <div>
              <h1 className="text-lg font-black tracking-tight">Founder & Developer Control Hub</h1>
              <p className="text-xs text-slate-400">Manage Venues, Access Status, Plans & Impersonation</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={fetchAllPlatformData}
              className="px-3 py-2 bg-slate-800 hover:bg-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <a
              href="/"
              className="px-3 py-2 bg-purple-600 hover:bg-purple-700 rounded-xl text-xs font-bold flex items-center gap-1.5 transition"
            >
              <span>Open Rota App</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
            <div className="text-[10px] font-bold uppercase text-slate-400">Total Registered Venues</div>
            <div className="text-2xl font-black text-slate-900 mt-1">{venues.length}</div>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
            <div className="text-[10px] font-bold uppercase text-slate-400">Active Accounts</div>
            <div className="text-2xl font-black text-emerald-600 mt-1">
              {venues.filter((v) => v.status !== 'suspended').length}
            </div>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
            <div className="text-[10px] font-bold uppercase text-slate-400">Total Staff Across Venues</div>
            <div className="text-2xl font-black text-purple-700 mt-1">
              {Object.values(staffCounts).reduce((a, b) => a + b, 0)}
            </div>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
            <div className="text-[10px] font-bold uppercase text-slate-400">Suspended / Paused</div>
            <div className="text-2xl font-black text-rose-600 mt-1">
              {venues.filter((v) => v.status === 'suspended').length}
            </div>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs">
          <div className="font-extrabold text-slate-900 text-xs flex items-center gap-1.5 mb-2.5">
            <Megaphone className="w-4 h-4 text-purple-600" />
            <span>Global Beta Tester Announcement Banner</span>
          </div>
          <form onSubmit={handlePostAnnouncement} className="flex gap-2 mb-3">
            <input
              type="text"
              value={newAnnouncement}
              onChange={(e) => setNewAnnouncement(e.target.value)}
              placeholder="e.g. Custom Break Rules & PDF Variance Reports are now live!"
              className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium"
            />
            <button type="submit" className="px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-bold hover:bg-slate-800">
              Publish Banner
            </button>
          </form>
          {announcements.length > 0 && (
            <div className="space-y-1.5">
              {announcements.map((a) => (
                <div key={a.id} className="flex items-center justify-between bg-purple-50/70 border border-purple-200 rounded-xl px-3 py-2 text-xs">
                  <span className="font-medium text-purple-950">{a.message}</span>
                  <button onClick={() => handleDeleteAnnouncement(a.id)} className="text-rose-500 hover:text-rose-700">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div className="font-extrabold text-slate-900 text-sm flex items-center gap-2">
              <Building2 className="w-4 h-4 text-purple-600" />
              <span>Registered Venues & Accounts</span>
            </div>

            <div className="relative w-64">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search venue, name, email..."
                className="w-full bg-slate-50 border border-slate-200 rounded-xl py-1.5 pl-8 pr-3 text-xs"
              />
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="text-[10px] font-bold uppercase text-slate-400 border-b border-slate-100">
                  <th className="pb-2">Venue & Owner</th>
                  <th className="pb-2">Username</th>
                  <th className="pb-2">Holiday Link Slug</th>
                  <th className="pb-2">Staff</th>
                  <th className="pb-2">Plan</th>
                  <th className="pb-2">Status</th>
                  <th className="pb-2 text-right">Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredVenues.map((v) => {
                  const isSuspended = v.status === 'suspended';
                  return (
                    <tr key={v.id} className="hover:bg-slate-50/70">
                      <td className="py-3">
                        <div className="font-extrabold text-slate-900 text-sm">{v.venue_name}</div>
                        <div className="text-[11px] text-slate-500">
                          {v.first_name} {v.last_name} • {v.email}
                        </div>
                      </td>

                      <td className="py-3 font-mono text-[11px] text-slate-700">
                        @{v.username}
                      </td>

                      <td className="py-3">
                        {v.holiday_slug ? (
                          <button
                            onClick={() => copyHolidayUrl(v.holiday_slug)}
                            className="px-2 py-1 bg-slate-100 hover:bg-purple-100 text-slate-700 hover:text-purple-900 rounded-lg text-[10px] font-mono flex items-center gap-1 transition"
                          >
                            {copiedSlug === v.holiday_slug ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                            <span>/holidays?venue={v.holiday_slug}</span>
                          </button>
                        ) : (
                          <span className="text-slate-400 text-[10px]">—</span>
                        )}
                      </td>

                      <td className="py-3 font-bold text-slate-700">
                        <span className="inline-flex items-center gap-1">
                          <Users className="w-3.5 h-3.5 text-slate-400" />
                          {staffCounts[v.id] || 0}
                        </span>
                      </td>

                      <td className="py-3">
                        <select
                          value={v.plan || 'beta'}
                          onChange={(e) => handleChangePlan(v.id, e.target.value)}
                          className="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-[11px] font-bold uppercase"
                        >
                          <option value="admin">Admin</option>
                          <option value="beta">Beta</option>
                          <option value="starter">Starter</option>
                          <option value="pro">Pro</option>
                        </select>
                      </td>

                      <td className="py-3">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                          isSuspended ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'
                        }`}>
                          {v.status || 'active'}
                        </span>
                      </td>

                      <td className="py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {onImpersonateVenue && (
                            <button
                              onClick={() => onImpersonateVenue(v)}
                              className="px-2.5 py-1 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-[10px] font-bold"
                              title="Open this venue's rota workspace"
                            >
                              Enter App
                            </button>
                          )}
                          <button
                            onClick={() => handleResetStaffPasscode(v)}
                            className="p-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg"
                            title="Reset Staff Holiday Pin"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleToggleStatus(v)}
                            className={`p-1.5 rounded-lg ${
                              isSuspended
                                ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                : 'bg-rose-50 text-rose-700 hover:bg-rose-100'
                            }`}
                            title={isSuspended ? 'Reactivate Account' : 'Suspend Account'}
                          >
                            {isSuspended ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Ban className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}