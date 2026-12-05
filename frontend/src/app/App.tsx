import { AppShell } from '../components/AppShell';
import { OverviewPage } from '../pages/OverviewPage';
import type { FetchSystemOptions } from '../services/systemApi';
import { ThemeProvider } from './theme';

interface AppProps {
  apiOptions?: FetchSystemOptions;
}

export function App({ apiOptions }: AppProps) {
  return (
    <ThemeProvider>
      <AppShell>
        <OverviewPage apiOptions={apiOptions} />
      </AppShell>
    </ThemeProvider>
  );
}

export default App;
