import { ListChecks, Megaphone, PhoneOutgoing } from 'lucide-react'
import { PageHeader } from '@/components/workspace/primitives'
import { SoonCard } from '@/components/workspace/soon'

export default function CampaignsPage() {
  return (
    <>
      <PageHeader title="Campaigns" description="Not built yet." />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <SoonCard icon={Megaphone} title="Call a list" body="Choose leads who gave consent and let an AI employee call them." />
        <SoonCard icon={PhoneOutgoing} title="Calling hours and retries" body="Call only at allowed times and try again when nobody answers." />
        <SoonCard icon={ListChecks} title="Results" body="See who answered, who is interested and who to call back." />
      </div>
    </>
  )
}
