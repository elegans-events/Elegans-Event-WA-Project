"use client";

import { useState, type ReactNode } from "react";
import { Eye, EyeOff } from "lucide-react";

export const PasswordInput = ({
  value,
  onChange,
  autoComplete = "current-password",
  placeholder = "Enter your password",
  className = "",
  required = false,
}: {
  value: string;
  onChange: (value: string) => void;
  autoComplete?: string;
  placeholder?: string;
  className?: string;
  required?: boolean;
}) => {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <input
        type={visible ? "text" : "password"}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        autoComplete={autoComplete}
        placeholder={placeholder}
        required={required}
        className={`${className} pr-11`}
      />
      <button
        type="button"
        onClick={() => setVisible((current) => !current)}
        className="absolute right-3 top-1/2 -translate-y-1/2 rounded p-1 text-neutral-500 hover:text-rose-deep"
        aria-label={visible ? "Hide password" : "Show password"}
        aria-pressed={visible}
      >
        {visible ? <EyeOff size={17} /> : <Eye size={17} />}
      </button>
    </div>
  );
};

export const COUNTRY_CODES = [
  { name: "United States", flag: "🇺🇸", dial: "+1" },
  { name: "United Kingdom", flag: "🇬🇧", dial: "+44" },
  { name: "Canada", flag: "🇨🇦", dial: "+1" },
  { name: "Australia", flag: "🇦🇺", dial: "+61" },
  { name: "France", flag: "🇫🇷", dial: "+33" },
  { name: "Germany", flag: "🇩🇪", dial: "+49" },
  { name: "Italy", flag: "🇮🇹", dial: "+39" },
  { name: "Spain", flag: "🇪🇸", dial: "+34" },
  { name: "Netherlands", flag: "🇳🇱", dial: "+31" },
  { name: "United Arab Emirates", flag: "🇦🇪", dial: "+971" },
  { name: "Saudi Arabia", flag: "🇸🇦", dial: "+966" },
  { name: "Singapore", flag: "🇸🇬", dial: "+65" },
  { name: "Japan", flag: "🇯🇵", dial: "+81" },
  { name: "Mexico", flag: "🇲🇽", dial: "+52" },
] as const;

export function PhoneInput({
  value,
  onChange,
  className = "",
  placeholder = "(555) 000-0000",
  required = false,
  name,
}: {
  value: string;
  onChange: (value: string) => void;
  className?: string;
  placeholder?: string;
  required?: boolean;
  name?: string;
}) {
  const [dial, setDial] = useState("+1");
  const localValue = value.startsWith("+") ? value.slice(value.indexOf(" ") + 1) : value;

  return (
    <div className="mt-2 flex">
      <select
        aria-label="Country code"
        value={dial}
        onChange={(event) => {
          setDial(event.target.value);
          onChange(`${event.target.value} ${localValue}`.trim());
        }}
        className="w-[94px] shrink-0 rounded-l-md border border-r-0 border-[#e7dfd8] bg-white px-2 py-3 text-sm"
      >
        {COUNTRY_CODES.map((country) => (
          <option key={`${country.name}-${country.dial}`} value={country.dial}>
            {country.flag} {country.dial}
          </option>
        ))}
      </select>
      <input
        name={name}
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        value={localValue}
        onChange={(event) => onChange(`${dial} ${event.target.value.trimStart()}`)}
        placeholder={placeholder}
        required={required}
        className={`${className} rounded-l-none`}
      />
    </div>
  );
}
