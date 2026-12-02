import { ImageResponse } from 'next/og';
import { ARCHETYPES, typeSlug } from '@/lib/quiz-data';

// The share card for /type/<slug> — what unfurls on iMessage/IG/X when someone
// posts their type. Bold serif name on brand-tinted paper.
export const alt = 'My NotCupid type';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const t = ARCHETYPES.find((a) => typeSlug(a.name) === slug) || ARCHETYPES[0];
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%', height: '100%', display: 'flex', flexDirection: 'column',
          alignItems: 'center', justifyContent: 'center',
          background: 'linear-gradient(135deg, #f6f6f6 0%, #eef2ff 55%, #f5f5f4 100%)',
          position: 'relative',
        }}
      >
        <div style={{ position: 'absolute', top: 54, display: 'flex', fontSize: 26, letterSpacing: 8, textTransform: 'uppercase', color: '#141414', fontWeight: 600 }}>
          ✦ A NOTCUPID TYPE
        </div>
        <div style={{ display: 'flex', fontSize: 92, fontStyle: 'italic', fontWeight: 700, color: '#141414', textAlign: 'center', padding: '0 80px', lineHeight: 1.05 }}>
          {t.name}
        </div>
        <div style={{ display: 'flex', marginTop: 28, fontSize: 30, letterSpacing: 4, textTransform: 'uppercase', color: '#d0402a', fontWeight: 600 }}>
          {t.tag}
        </div>
        <div style={{ position: 'absolute', bottom: 48, display: 'flex', alignItems: 'center', gap: 14, fontSize: 28, color: '#6b6b6b' }}>
          <span style={{ color: '#141414', fontWeight: 700 }}>Not</span>
          <span style={{ color: '#d0402a', fontWeight: 700, marginLeft: -12 }}>Cupid</span>
          <span>· find your type at notcupid.com</span>
        </div>
      </div>
    ),
    size
  );
}
