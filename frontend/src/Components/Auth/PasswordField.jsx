import { Eye, EyeOff, ShieldCheck } from "lucide-react";
import { useId, useState } from "react";

export default function PasswordField({ label = "Password", autoComplete, placeholder, value, onChange, disabled }) {
    const id = useId();
    const [visible, setVisible] = useState(false);
    const ToggleIcon = visible ? EyeOff : Eye;

    return (
        <div className="space-y-1.5">
            <label htmlFor={id} className="text-xs font-bold text-gray-500 uppercase tracking-wider">{label} *</label>
            <div className="relative">
                <ShieldCheck aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
                <input id={id}
                    type={visible ? "text" : "password"}
                    autoComplete={autoComplete}
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    required
                    placeholder={placeholder}
                    className="w-full h-12 pl-11 pr-12 bg-gray-50 border-2 border-gray-100 rounded-xl text-sm font-bold text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-primary focus:bg-white transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                    value={value}
                    onChange={onChange}
                    disabled={disabled}
                />
                <button type="button"
                    aria-label={(visible ? "Hide " : "Show ") + label.toLowerCase()}
                    aria-controls={id}
                    onClick={() => setVisible(current => !current)}
                    disabled={disabled}
                    className="absolute inset-y-0 right-1 my-auto grid size-11 cursor-pointer place-items-center rounded-lg text-gray-600 hover:bg-primary-pale hover:text-primary-dark focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-dark disabled:cursor-not-allowed disabled:opacity-50"
                >
                    <ToggleIcon aria-hidden="true" size={18} />
                </button>
            </div>
        </div>
    );
}
