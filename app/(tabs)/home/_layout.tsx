import { SectionStack } from '../../../src/views/section-stack';

export const unstable_settings = { anchor: 'index' };

export default function Layout() {
  return <SectionStack screens={{ index: 'OpenFit', 'start-workout': 'Start workout' }} />;
}
