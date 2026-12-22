
import { accountDeletionEnabled } from '../../../server/environment';
import { PageHeader } from '../ui';
import { SecuritySettings } from './security';

export default function SecurityPage() {
  return <><PageHeader title="Account security" description="Export your academic data or delete your account" />
    <SecuritySettings deletionEnabled={accountDeletionEnabled()} /></>;
}
