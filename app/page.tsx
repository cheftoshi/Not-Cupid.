import LandingClient from './landing-client'
import { bostonActivityLine } from '@/lib/public-activity'

// The public introduction shows one real, hourly-cached count (members and
// open plans in Boston), and only above a floor. No live per-visit reads.
export const revalidate = 3600

export default async function Home() {
  const activity = await bostonActivityLine()
  return <LandingClient activity={activity} />
}
