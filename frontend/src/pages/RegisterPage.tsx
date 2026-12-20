import { useState } from 'react';
import { ArrowRight, KeyRound, ShieldAlert, Smartphone, User as UserIcon } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { authApi, extractApiError } from '../services/api';

const DEMO_MODE = import.meta.env.VITE_DEMO_MODE === 'true';

export function RegisterPage() {
  const { setSession } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const prefill = (location.state as {
    countryCode?: string;
    mobileNumber?: string;
    message?: string;
  }) || {};

  const [fullName, setFullName] = useState('');
  const [countryCode, setCountryCode] = useState(DEMO_MODE ? '+1' : (prefill.countryCode || '+91'));
  const [mobileNumber, setMobileNumber] = useState(DEMO_MODE ? (/^20255501\d{2}$/.test(prefill.mobileNumber || '') ? prefill.mobileNumber || '' : '') : prefill.mobileNumber || '');
  const [step, setStep] = useState<'DETAILS' | 'OTP'>('DETAILS');
  const [otpCode, setOtpCode] = useState('');
  const [devPreviewOtp, setDevPreviewOtp] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await authApi.sendOtp({
        countryCode,
        mobileNumber,
        purpose: 'REGISTER',
      });
      setDevPreviewOtp(res.devPreviewOtp || null);
      setStep('OTP');
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await authApi.register({
        fullName,
        countryCode,
        mobileNumber,
        otpCode,
      });
      setSession(res.token, res.user);
      navigate('/dashboard');
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col justify-center items-center px-4 py-12 text-[#0F172A]">
      <div className="w-full max-w-md bg-white rounded-3xl border border-slate-200 shadow-lg p-8">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-11 h-11 rounded-2xl bg-[#4338CA] text-white flex items-center justify-center">
            <ShieldAlert className="w-6 h-6 text-[#10B981]" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[#0F172A]">Create Account</h1>
            <p className="text-xs text-slate-500">Protect your connecting train journeys</p>
          </div>
        </div>

        {prefill.message && step === 'DETAILS' && (
          <div className="mb-4 p-3 rounded-xl bg-[#EEF2FF] border border-indigo-200 text-xs text-[#4338CA]">
            {prefill.message}
          </div>
        )}

        {DEMO_MODE && (
          <div className="mb-4 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
            <p className="font-semibold mb-1">Protected Demonstration</p>
            <p>Use country code +1 and a fictional number between 2025550100 and 2025550199.</p>
            <p className="mt-1">Use fictional names only. Do not enter real mobile numbers, PNRs, personal details or passenger locations.</p>
            <p className="mt-1">OTP codes are simulated and displayed here. No real SMS is sent. Demo accounts are not private accounts.</p>
          </div>
        )}

        {error && (
          <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
            {error}
          </div>
        )}

        {devPreviewOtp && (
          <div className="mb-4 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
            <span className="font-semibold">[DEV MOCK OTP]</span> Use code{' '}
            <span className="font-mono font-bold text-sm">{devPreviewOtp}</span> to verify.
          </div>
        )}

        {step === 'DETAILS' ? (
          <form onSubmit={handleRequestOtp} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1.5">
                {DEMO_MODE ? 'Fictional Demo Name' : 'Full Name'}
              </label>
              <div className="relative">
                <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder={DEMO_MODE ? 'Demo Passenger' : 'Your full name'}
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#4338CA]"
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1.5">
                {DEMO_MODE ? 'Fictional Demo Number' : 'Mobile Number'}
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={countryCode}
                  readOnly={DEMO_MODE}
                  onChange={(e) => setCountryCode(e.target.value)}
                  className="w-20 px-3 py-2.5 rounded-xl border border-slate-300 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[#4338CA]"
                  required
                />
                <div className="relative flex-1">
                  <Smartphone className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <input
                    type="tel"
                    value={mobileNumber}
                    onChange={(e) => setMobileNumber(e.target.value)}
                    placeholder={DEMO_MODE ? '2025550101' : '9876543210'}
                    pattern={DEMO_MODE ? '20255501[0-9]{2}' : undefined}
                    maxLength={DEMO_MODE ? 10 : 15}
                    autoComplete={DEMO_MODE ? 'off' : 'tel-national'}
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#4338CA]"
                    required
                  />
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 px-4 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
            >
              {loading ? 'Sending OTP...' : 'Send Verification OTP'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        ) : (
          <form onSubmit={handleRegister} className="space-y-4">
            <p className="text-sm text-slate-600">
              {devPreviewOtp
                ? 'Enter the simulated verification code displayed above. No SMS was sent.'
                : <>Enter the verification code for <span className="font-semibold">{countryCode} {mobileNumber}</span>.</>}
            </p>
            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1.5">
                Verification OTP
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="text"
                  maxLength={6}
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  placeholder="123456"
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 text-sm font-mono tracking-widest focus:outline-none focus:ring-2 focus:ring-[#4338CA]"
                  required
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 px-4 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
            >
              {loading ? 'Creating Account...' : 'Verify & Create Account'}
            </button>

            <button
              type="button"
              onClick={() => {
                setStep('DETAILS');
                setOtpCode('');
                setDevPreviewOtp(null);
                setError(null);
              }}
              className="w-full py-2 text-xs font-medium text-slate-600 hover:text-[#0F172A]"
            >
              Back to details
            </button>
          </form>
        )}

        <div className="mt-6 pt-5 border-t border-slate-100 text-center text-xs text-slate-600">
          Already registered?{' '}
          <Link to="/login" className="text-[#4338CA] font-semibold hover:underline">
            Sign in
          </Link>
        </div>
      </div>
    </div>
  );
}
