import { useState } from 'react';
import { useT } from '../i18n';
import type { ResolvedTheme } from '../lib/theme';
import { Icon } from './icons';
import TooltipButton from './TooltipButton';
import './PageHeader.css';

type Props = {
  page: 'manager' | 'settings';
  theme: ResolvedTheme;
  onTheme: (theme: ResolvedTheme) => void;
  onNavigate: () => Promise<void>;
};

export default function PageHeader({ page, theme, onTheme, onNavigate }: Props) {
  const t = useT();
  const [failed, setFailed] = useState(false);
  const navigate = async () => {
    setFailed(false);
    try {
      await onNavigate();
    } catch {
      setFailed(true);
    }
  };
  const dark = theme === 'dark';
  return (
    <header>
      <div className="topbar">
        <div className="topbar-inner">
          <span className="brand">
            <span className="brand-mark">
              <Icon name="logo" size={26} />
            </span>
            Tab Station
          </span>
          {page === 'settings' && (
            <>
              <span aria-hidden="true">/</span>
              <span className="page-label">{t('settings.title')}</span>
              <span className="brand-ver num">v{chrome.runtime.getManifest().version}</span>
            </>
          )}
          <div className="topbar-actions">
            <TooltipButton
              title={t(dark ? 'nav.toLight' : 'nav.toDark')}
              onClick={() => onTheme(dark ? 'light' : 'dark')}
            >
              <Icon name={dark ? 'sun' : 'moon'} size={18} />
            </TooltipButton>
            {page === 'manager' && (
              <TooltipButton title={t('settings.title')} onClick={() => void navigate()}>
                <Icon name="gear" size={18} />
              </TooltipButton>
            )}
          </div>
          {failed && <span role="alert">{t('toast.operationFailed')}</span>}
        </div>
      </div>
      {page === 'settings' && (
        <div className="settings-return">
          <button onClick={() => void navigate()}>
            <Icon name="arrowLeft" size={16} />
            {t('nav.backToManager')}
          </button>
        </div>
      )}
    </header>
  );
}
