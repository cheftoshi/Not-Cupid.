import Link from 'next/link'
import PublicHeader from '@/components/public-header'
import styles from './page.module.css'

export default function LandingClient({ activity = null }: { activity?: string | null }) {
  return <main className={styles.land}>
    <PublicHeader />
    <section className={styles.landHero}>
      <div className={styles.heroCopy}>
        <h1 className={styles.landH1}>Meet your <em>people.</em></h1>
        <p className={styles.landLede}>Dating and friendship in your city, matched on personality. No swiping.</p>
        <Link prefetch={false} href="/quiz" className={styles.landAuthPrimary}>Start connecting</Link>
        <div className={styles.lineLabels}><span>Free quiz</span><span>You choose who you meet</span></div>
        {activity && <p className={styles.liveCount}>{activity}</p>}
      </div>
      <aside className={styles.preview} aria-label="Illustrative product previews">
        <article className={styles.typeCard}>
          <span className={styles.cardLabel}>Example type</span>
          <p className={styles.previewTitle}>The Curious Realist</p>
          <div className={styles.chips}><span>Open</span><span>Steady</span><span>Warm</span></div>
        </article>
      </aside>
    </section>
    <section className={styles.stepsSection} aria-labelledby="steps-heading">
      <h2 id="steps-heading">How it works</h2>
      <ol className={styles.steps}>
        <li><span aria-hidden>1</span><div><h3>Take the quiz</h3><p>12 questions inspired by the six HEXACO personality traits.</p></div></li>
        <li><span aria-hidden>2</span><div><h3>See who fits</h3><p>Dates, friends, or both. You decide.</p></div></li>
        <li><span aria-hidden>3</span><div><h3>Meet up</h3><p>Say hello or join a plan nearby.</p></div></li>
      </ol>
      <Link prefetch={false} href="/how-it-works" className={styles.learnLink}>More about how it works</Link>
    </section>
  </main>
}
