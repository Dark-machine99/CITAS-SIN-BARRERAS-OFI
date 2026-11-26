import { ShieldAlert, UserRoundCog } from 'lucide-react'
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router'
import { useAuth } from '../../app/providers/AuthProvider'
import { Button } from '../../components/ui/Button'

function AdminSessionLoading() {
  return <main className="session-state" aria-busy="true" aria-live="polite">
    <UserRoundCog aria-hidden="true" />
    <span className="eyebrow">Acceso administrativo seguro</span>
    <h1>Verificando tu cuenta…</h1>
    <p>Estamos comprobando tu sesión y tus permisos antes de abrir la gestión.</p>
  </main>
}

function AdminVerificationError() {
  const auth = useAuth()
  const navigate = useNavigate()
  return <main className="session-state" role="alert">
    <ShieldAlert aria-hidden="true" />
    <h1>No pudimos verificar tu acceso administrativo</h1>
    <p>La gestión permanece bloqueada. Reintenta la verificación o vuelve a iniciar sesión.</p>
    <div className="button-row">
      <Button onClick={() => void auth.reloadAccount().catch(() => undefined)}>Reintentar</Button>
      <Button variant="secondary" onClick={() => void auth.signOut().finally(() => navigate('/login', { replace: true }))}>Volver al ingreso</Button>
    </div>
  </main>
}

export function RequireAdmin() {
  const auth = useAuth()
  const location = useLocation()

  if (auth.status === 'loading') return <AdminSessionLoading />
  if (auth.status === 'signed-out') return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />
  if (auth.status === 'error') return <AdminVerificationError />
  if (auth.profile?.role !== 'admin' || auth.profile.must_change_password) return <Navigate to="/acceso-denegado" replace />
  return <Outlet />
}
