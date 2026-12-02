import type { QueryClient } from '@tanstack/react-query';
import type { YunQiClient } from '@yunqi/client';
import { useEffect, type PropsWithChildren } from 'react';
import { prepareOutgoingStylesOnIdle } from '../lib/outgoing-visual';
import { ErrorBoundaryProvider } from './ErrorBoundaryProvider';
import { QueryProvider } from './QueryProvider';
import { MotionProvider, useMotionLevel } from './MotionProvider';
import { ThemeProvider } from './ThemeProvider';
import { YunQiClientProvider } from './YunQiClientProvider';

export interface AppProvidersProps extends PropsWithChildren {
  readonly queryClient?: QueryClient;
  readonly yunqiClient?: YunQiClient;
}

function OutgoingStylePreparation() {
  const motion = useMotionLevel();
  useEffect(() => {
    if (motion === 'full') return prepareOutgoingStylesOnIdle();
  }, [motion]);
  return null;
}

export function AppProviders({
  children,
  queryClient,
  yunqiClient,
}: AppProvidersProps) {
  return (
    <ErrorBoundaryProvider>
      <MotionProvider>
        <OutgoingStylePreparation />
        <ThemeProvider>
          <QueryProvider client={queryClient}>
            <YunQiClientProvider client={yunqiClient}>
              {children}
            </YunQiClientProvider>
          </QueryProvider>
        </ThemeProvider>
      </MotionProvider>
    </ErrorBoundaryProvider>
  );
}
