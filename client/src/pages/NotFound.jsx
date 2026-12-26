import React from 'react';
import { Link } from 'react-router-dom';
import BrandLogo from '../components/BrandLogo';

const NotFound = () => (
  <main
    style={{
      minHeight: '100dvh',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '24px',
      background: 'var(--bg-void, #09090b)',
      color: 'var(--text-primary, #fafafa)',
      textAlign: 'center',
    }}
  >
    <BrandLogo size="md" showTagline={true} />
    <div
      style={{
        marginTop: 28,
        padding: '32px 28px',
        background: 'var(--bg-secondary, #111114)',
        border: '1px solid var(--border-subtle, rgba(255,255,255,0.08))',
        borderRadius: 12,
        maxWidth: 460,
        width: '100%',
      }}
    >
      <div
        style={{
          fontFamily: 'var(--font-mono)',
          fontSize: '0.8rem',
          fontWeight: 800,
          color: '#ffd000',
          letterSpacing: '0.12em',
          marginBottom: 8,
        }}
      >
        ERROR 404
      </div>
      <h1 style={{ fontSize: '1.65rem', marginBottom: 10 }}>Broadcast Route Not Found</h1>
      <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', marginBottom: 24, lineHeight: 1.55 }}>
        The requested broadcast URL or studio page does not exist or has moved.
      </p>
      <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
        <Link to="/" className="btn-esports">
          Return Home
        </Link>
        <Link to="/dashboard" className="btn-esports btn-esports-secondary">
          Open Studio Dashboard
        </Link>
      </div>
    </div>
  </main>
);

export default NotFound;
