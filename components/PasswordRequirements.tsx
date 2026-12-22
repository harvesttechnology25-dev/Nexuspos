import React from 'react';
import { Check, Circle } from 'lucide-react';
import { getPasswordChecks, PASSWORD_MIN_LENGTH } from '../utils/passwordPolicy';

interface PasswordRequirementsProps {
  password: string;
  language?: 'sw' | 'en';
  tone?: 'light' | 'dark';
}

export const PasswordRequirements: React.FC<PasswordRequirementsProps> = ({
  password,
  language = 'sw',
  tone = 'light',
}) => {
  const checks = getPasswordChecks(password);
  const isSw = language === 'sw';

  const rules = [
    {
      ok: checks.startsWithUpper,
      label: isSw ? 'Inaanza na herufi kubwa (A-Z)' : 'Starts with a capital letter (A-Z)',
    },
    {
      ok: checks.hasNumber,
      label: isSw ? 'Ina angalau namba moja (0-9)' : 'Contains at least one number (0-9)',
    },
    {
      ok: checks.hasSpecial,
      label: isSw ? 'Ina alama maalum (@ # $ % ! *)' : 'Contains a special character (@ # $ % ! *)',
    },
    {
      ok: checks.minLength,
      label: isSw ? `Angalau herufi ${PASSWORD_MIN_LENGTH}` : `At least ${PASSWORD_MIN_LENGTH} characters`,
    },
  ];

  const containerCls =
    tone === 'dark'
      ? 'bg-slate-900/70 border border-slate-700/80 text-slate-300'
      : 'bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300';

  const okCls =
    tone === 'dark' ? 'text-emerald-400' : 'text-emerald-600 dark:text-emerald-400';

  const pendingCls =
    tone === 'dark' ? 'text-slate-400' : 'text-slate-500 dark:text-slate-400';

  return (
    <div className={`rounded-xl px-3 py-2.5 text-[11px] ${containerCls}`}>
      <p className="font-bold mb-1.5 opacity-90">
        {isSw ? 'Sheria za neno la siri (mfano: Nexus@2026):' : 'Password rules (e.g., Nexus@2026):'}
      </p>
      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1">
        {rules.map((rule) => (
          <li
            key={rule.label}
            className={`flex items-center gap-1.5 transition-colors ${rule.ok ? okCls + ' font-semibold' : pendingCls}`}
          >
            {rule.ok ? (
              <Check className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Circle className="w-2.5 h-2.5 shrink-0 opacity-60 mx-0.5" />
            )}
            <span>{rule.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
};
