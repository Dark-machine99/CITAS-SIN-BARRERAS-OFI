import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MedicalAdminDemoProvider, cancelConfirmedAdminAppointment, useMedicalAdminDemo } from '../app/providers/MedicalAdminDemoProvider'
import { AdminAppointmentsPage, AdminDashboardPage } from '../features/admin/AdminPages'
import { createMedicalAdminStore } from '../services/mock/medicalAdminData'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function ConcurrentCancellationHarness() {
  const store = useMedicalAdminDemo()
  return <><button type="button" onClick={() => store.cancelAdminAppointment('med-1')}>Simular cambio concurrente</button><AdminAppointmentsPage /></>
}

describe('cancelación y reporte administrativo de demostración', () => {
  it('cancela únicamente confirmadas y sincroniza las proyecciones Admin y Médico', () => {
    const original = createMedicalAdminStore()
    const outcome = cancelConfirmedAdminAppointment(original, 'med-1')

    expect(outcome.result).toEqual({ ok: true })
    expect(outcome.store.adminAppointments.find((item) => item.id === 'med-1')?.status).toBe('cancelled')
    expect(outcome.store.doctorAppointments.find((item) => item.id === 'med-1')?.status).toBe('cancelled')
    expect(original.adminAppointments.find((item) => item.id === 'med-1')?.status).toBe('confirmed')
  })

  it('rechaza estados terminales y citas inexistentes sin modificar el store', () => {
    const original = createMedicalAdminStore()
    const terminal = cancelConfirmedAdminAppointment(original, 'adm-4')
    const missing = cancelConfirmedAdminAppointment(original, 'no-existe')

    expect(terminal).toEqual({ store: original, result: { ok: false, reason: 'terminal' } })
    expect(missing).toEqual({ store: original, result: { ok: false, reason: 'not-found' } })
  })

  it('muestra el reporte inicial, confirma la cancelación y actualiza reporte, fila y dashboard', async () => {
    const user = userEvent.setup()
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    render(<MedicalAdminDemoProvider><AdminDashboardPage /><AdminAppointmentsPage /></MedicalAdminDemoProvider>)

    const report = screen.getByRole('region', { name: 'Estado de las citas' })
    expect(within(report).getByLabelText('Total de citas: 4')).toBeInTheDocument()
    expect(within(report).getByLabelText('Confirmadas: 3')).toBeInTheDocument()
    expect(within(report).getByLabelText('Canceladas: 1')).toBeInTheDocument()
    expect(within(report).getByLabelText('Atendidas: 0')).toBeInTheDocument()
    expect(within(report).getByLabelText('Inasistencias: 0')).toBeInTheDocument()
    expect(screen.getAllByText('Demostración: cambios no persistentes')).toHaveLength(2)

    await user.click(screen.getByRole('button', { name: 'Cancelar cita MED-D2F4' }))
    const dialog = screen.getByRole('dialog', { name: 'Cancelar cita' })
    expect(within(dialog).getByText(/se conservará en el historial de la demostración/i)).toBeInTheDocument()
    const confirm = within(dialog).getByRole('button', { name: 'Sí, cancelar cita' })
    expect(confirm).toHaveFocus()

    await user.click(confirm)

    const feedback = screen.getByRole('status', { name: '' })
    expect(feedback).toHaveTextContent(/se canceló en la demostración y su historial se conserva/i)
    expect(feedback).toHaveFocus()
    expect(within(report).getByLabelText('Confirmadas: 2')).toBeInTheDocument()
    expect(within(report).getByLabelText('Canceladas: 2')).toBeInTheDocument()
    expect(screen.getAllByLabelText('Confirmadas: 2')).toHaveLength(2)
    expect(screen.getAllByLabelText('Canceladas: 2')).toHaveLength(2)

    const updatedRow = screen.getByRole('row', { name: /MED-D2F4/i })
    expect(within(updatedRow).getByText('Cancelada')).toBeInTheDocument()
    expect(within(updatedRow).queryByRole('button', { name: /cancelar cita/i })).not.toBeInTheDocument()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('no ofrece acción de cancelación para una cita terminal', () => {
    render(<MedicalAdminDemoProvider><AdminAppointmentsPage /></MedicalAdminDemoProvider>)

    const cancelledRow = screen.getByRole('row', { name: /ADM-C6A8/i })
    expect(within(cancelledRow).getByText('Cancelada')).toBeInTheDocument()
    expect(within(cancelledRow).getByText('Estado terminal')).toBeInTheDocument()
    expect(within(cancelledRow).queryByRole('button', { name: /cancelar cita/i })).not.toBeInTheDocument()
  })

  it('anuncia un error y no informa éxito si la cita cambia antes de confirmar', async () => {
    const user = userEvent.setup()
    render(<MedicalAdminDemoProvider><ConcurrentCancellationHarness /></MedicalAdminDemoProvider>)

    await user.click(screen.getByRole('button', { name: 'Cancelar cita MED-D2F4' }))
    await user.click(screen.getByRole('button', { name: 'Simular cambio concurrente' }))
    const confirm = screen.getByRole('button', { name: 'Sí, cancelar cita' })
    await user.click(confirm)

    expect(screen.getByRole('alert')).toHaveTextContent(/estado terminal y no puede cancelarse/i)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(confirm).toHaveFocus()
  })
})
