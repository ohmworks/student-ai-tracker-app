
import { accountDeletionEnabled } from '../../../server/environment';
import { PageHeader } from '../ui';
import { SecuritySettings } from './security';

export default function SecurityPage() {
  return <><PageHeader title="Account security" description="Manage your academic data and account." />
    <SecuritySettings deletionEnabled={accountDeletionEnabled()} /></>;
}
