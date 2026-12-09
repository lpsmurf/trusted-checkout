import { lazy, Suspense, useEffect } from 'react'
import { Outlet, Route, Routes, useLocation } from 'react-router'
import { Header } from './components/Header'
import { Footer } from './components/Footer'
import Landing from './pages/Landing'

const Tutorial = lazy(() => import('./pages/Tutorial'))
const Deck = lazy(() => import('./pages/Deck'))
const Faq = lazy(() => import('./pages/Faq'))
const Licenses = lazy(() => import('./pages/Licenses'))

const titles: Record<string, string> = {
  '/': 'Trusted Checkout by HFSP Labs',
  '/tutorial': 'Try it in 3 minutes, Trusted Checkout',
  '/faq': 'FAQ, Trusted Checkout',
  '/licenses': 'Licences, Trusted Checkout',
}

function Layout() {
  const { pathname, hash } = useLocation()
  useEffect(() => {
    document.title = titles[pathname] ?? (pathname.startsWith('/deck') ? 'Pitch deck, Trusted Checkout' : titles['/'])
    if (!hash) window.scrollTo(0, 0)
  }, [pathname, hash])
  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-white focus:px-4 focus:py-2">Skip to content</a>
      <Header />
      <main id="main">
        <Suspense fallback={<div className="min-h-[60vh]" />}><Outlet /></Suspense>
      </main>
      <Footer />
    </>
  )
}

function NotFound() {
  return (
    <div className="container-x section-y">
      <h1 className="text-[40px] font-bold">Page not found</h1>
      <p className="mt-3 text-ink-2"><a className="link" href="/">Go to the home page</a></p>
    </div>
  )
}

export default function App() {
  return (
    <Routes>
      <Route path="/deck" element={<Suspense fallback={null}><Deck /></Suspense>} />
      <Route path="/deck/:n" element={<Suspense fallback={null}><Deck /></Suspense>} />
      <Route element={<Layout />}>
        <Route index element={<Landing />} />
        <Route path="/tutorial" element={<Tutorial />} />
        <Route path="/faq" element={<Faq />} />
        <Route path="/licenses" element={<Licenses />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  )
}
