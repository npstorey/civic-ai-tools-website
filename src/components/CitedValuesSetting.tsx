import type { ReactNode } from 'react';
import { citedValuesSettingOn } from '@/lib/cited-values/setting';
import { CitedValuesSettingProvider } from '@/components/CitedValuesSettingProvider';

/**
 * The instance's cited-values setting (CV3b, Sprint CV-1, website #837; `SITE_CITED_VALUES`), resolved on the server for
 * the root layout, as `OutputFormatSetting` resolves `SITE_OUTPUT_FORMAT`. A server component, so it adds nothing to
 * what the page is sent: with the setting off it renders its children alone, and the tree is the base's; with it on it
 * mounts `CitedValuesSettingProvider`.
 */
export function CitedValuesSetting({ children }: { children: ReactNode }) {
  return citedValuesSettingOn() ? <CitedValuesSettingProvider>{children}</CitedValuesSettingProvider> : <>{children}</>;
}
