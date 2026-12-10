import React, { useState } from 'react';
import { Building2, KeyRound, Mail, User, LogIn, UserPlus, AlertCircle, ShieldCheck } from 'lucide-react';
import { supabase } from './supabase';

export default function AuthPortal({ onAuthenticated }) {
  const [mode, setMode] = useState('LOGIN'); // 'LOGIN' | 'SIGNUP'
  const [identifier, setIdentifier] = useState(''); // email or username
  const [password, setPassword] = useState('');

  // Sign up fields
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [venueName, setVenueName] = useState('');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [signupPassword, setSignupPassword] = useState('');

  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleLogin = async (e) => {
    e.preventDefault();
    setError('');
    if (!supabase) {
      setError('Supabase client is not configured.');
      return;
    }

    setLoading(true);
    try {
      let loginEmail = identifier.trim().toLowerCase();

      if (!loginEmail.includes('@')) {
        const { data: resolvedEmail, error: rpcErr } = await supabase.rpc('get_email_by_username', {
          p_username: loginEmail
        });
        if (rpcErr || !resolvedEmail) {
          setError('No account found with that username.');
          setLoading(false);
          return;
        }
        loginEmail = resolvedEmail;
      }

      const { data: authData, error: signInErr } = await supabase.auth.signInWithPassword({
        email: loginEmail,
        password
      });

      if (signInErr || !authData.user) {
        setError('Invalid username/email or password.');
        setLoading(false);
        return;
      }

      const { data: venueData, error: venueErr } = await supabase
        .from('venues')
        .select('*')
        .eq('owner_id', authData.user.id)
        .maybeSingle();

      if (venueErr || !venueData) {
        setError('No venue workspace linked to this account.');
        await supabase.auth.signOut();
        setLoading(false);
        return;
      }

      if (venueData.status === 'suspended') {
        setError('This venue account has been suspended. Please contact support.');
        await supabase.auth.signOut();
        setLoading(false);
        return;
      }

      await supabase
        .from('venues')
        .update({ last_login_at: new Date().toISOString() })
        .eq('id', venueData.id);

      onAuthenticated(venueData);
    } catch (err) {
      console.error(err);
      setError('Unable to sign in right now. Check your connection.');
    } finally {
      setLoading(false);
    }
  };

  const handleSignup = async (e) => {
    e.preventDefault();
    setError('');
    if (!supabase) {
      setError('Database connection required to register a new venue.');
      return;
    }

    if (signupPassword.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setLoading(true);
    try {
      const cleanEmail = email.trim().toLowerCase();
      const cleanUsername = username.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');

      const { data: existingEmail } = await supabase.rpc('get_email_by_username', {
        p_username: cleanUsername
      });
      if (existingEmail) {
        setError('That username is already taken. Please choose another.');
        setLoading(false);
        return;
      }

      const { data: authData, error: signUpErr } = await supabase.auth.signUp({
        email: cleanEmail,
        password: signupPassword
      });

      if (signUpErr || !authData.user) {
        setError(signUpErr?.message || 'Could not create account.');
        setLoading(false);
        return;
      }

      const baseSlug = venueName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '') || 'venue';
      const randomTag = Math.random().toString(36).substring(2, 6);
      const venueId = `${baseSlug.replace(/-/g, '_')}_${randomTag}`;
      const holidaySlug = `${baseSlug}-${randomTag}`;

      const newVenue = {
        id: venueId,
        owner_id: authData.user.id,
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        venue_name: venueName.trim(),
        email: cleanEmail,
        username: cleanUsername,
        holiday_slug: holidaySlug,
        status: 'active',
        plan: 'beta',
        last_login_at: new Date().toISOString()
      };

      const { error: insertErr } = await supabase.from('venues').insert(newVenue);
      if (insertErr) {
        setError(insertErr.message);
        setLoading(false);
        return;
      }

      await supabase.from('venue_settings').insert({
        id: `${venueId}_config`,
        venue_id: venueId,
        presets_by_day: {
          default: [
            { label: 'Set OFF', isOff: true },
            { label: 'Paid Holiday (Accrual)', isPaidHoliday: true },
            { label: '12pm – 8pm (Prep)', start: '12:00', end: '20:00', categoryId: 'PREP' },
            { label: '4pm – 1am (Close)', start: '16:00', end: '01:00', categoryId: 'CLOSING' }
          ]
        },
        standard_staff_count: { mon: 1, tue: 1, wed: 2, thu: 3, fri: 3, sat: 4, sun: 2 },
        standard_daily_hours: { mon: 8, tue: 8, wed: 16, thu: 24, fri: 27, sat: 32, sun: 16 },
        labour_ceiling_pct: 30.0,
        break_rules: {
          paid: false,
          tiers: [
            { minHours: 6, breakMinutes: 20 },
            { minHours: 12.01, breakMinutes: 45 }
          ]
        }
      });

      onAuthenticated(newVenue);
    } catch (err) {
      console.error(err);
      setError('Failed to create venue account.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4 font-sans">
      <div className="w-full max-w-md bg-white rounded-3xl p-6 sm:p-8 shadow-2xl border border-slate-100">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-11 h-11 rounded-2xl bg-slate-900 text-white flex items-center justify-center font-black text-base shadow-md">
            <Building2 className="w-5 h-5 text-purple-400" />
          </div>
          <div>
            <h1 className="text-xl font-black text-slate-900 tracking-tight">Rota & Payroll OS</h1>
            <p className="text-xs font-semibold text-slate-400">Hospitality Operations & Staff Leave Desk</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl mb-5 text-xs font-bold">
          <button
            type="button"
            onClick={() => { setMode('LOGIN'); setError(''); }}
            className={`py-2 rounded-lg transition flex items-center justify-center gap-1.5 ${
              mode === 'LOGIN' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <LogIn className="w-3.5 h-3.5" />
            <span>Sign In</span>
          </button>

          <button
            type="button"
            onClick={() => { setMode('SIGNUP'); setError(''); }}
            className={`py-2 rounded-lg transition flex items-center justify-center gap-1.5 ${
              mode === 'SIGNUP' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Create Account</span>
          </button>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-2 text-rose-800 text-xs">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
        )}

        {mode === 'LOGIN' ? (
          <form onSubmit={handleLogin} className="space-y-3.5 text-xs">
            <div>
              <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Username or Email</label>
              <div className="relative">
                <input
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="Enter username or email"
                  autoFocus
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl py-2.5 pl-9 pr-3 font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-purple-500/20"
                />
                <User className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              </div>
            </div>

            <div>
              <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Password</label>
              <div className="relative">
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl py-2.5 pl-9 pr-3 font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-purple-500/20"
                />
                <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-bold text-xs transition shadow-sm mt-2"
            >
              {loading ? 'Signing in...' : 'Sign In'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleSignup} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">First Name</label>
                <input
                  type="text"
                  required
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  placeholder="First name"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 font-bold text-slate-800"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Second Name</label>
                <input
                  type="text"
                  required
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  placeholder="Second name"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 font-bold text-slate-800"
                />
              </div>
            </div>

            <div>
              <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Venue Name</label>
              <div className="relative">
                <input
                  type="text"
                  required
                  value={venueName}
                  onChange={(e) => setVenueName(e.target.value)}
                  placeholder="e.g. Next Door"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl py-2.5 pl-9 pr-3 font-bold text-slate-800"
                />
                <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              </div>
            </div>

            <div>
              <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Email Address</label>
              <div className="relative">
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@venue.co.uk"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl py-2.5 pl-9 pr-3 font-bold text-slate-800"
                />
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Username</label>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="username"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 font-bold text-slate-800"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Password</label>
                <input
                  type="password"
                  required
                  value={signupPassword}
                  onChange={(e) => setSignupPassword(e.target.value)}
                  placeholder="Min 6 chars"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 font-bold text-slate-800"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 bg-purple-600 hover:bg-purple-700 text-white rounded-xl font-bold text-xs transition shadow-sm mt-2"
            >
              {loading ? 'Creating Workspace...' : 'Create Venue Account'}
            </button>
          </form>
        )}

        <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between text-[10px] font-medium text-slate-400">
          <span className="flex items-center gap-1"><ShieldCheck className="w-3.5 h-3.5 text-emerald-500" /> Encrypted Supabase Auth</span>
          <span>UK Payroll Ready</span>
        </div>
      </div>
    </div>
  );
}