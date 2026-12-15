import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as rentalsApi from '@/features/rentals/api'

import { ContractSigningPage } from './ContractSigningPage'

function renderPage() {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  })
  return render(
    <QueryClientProvider client={client}>
      <ContractSigningPage />
    </QueryClientProvider>,
  )
}

describe('ContractSigningPage', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/sign-contract')
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    window.history.replaceState(null, '', '/sign-contract')
  })

  it('shows invalid link error when no token is present in the URL and recovers on hashchange', async () => {
    vi.spyOn(rentalsApi, 'previewContractSigning').mockResolvedValueOnce({
      state: 'expired',
      summary: {
        contractNumber: 'RNT-2026-00010',
        agencyName: 'Al Arabia Rent a Car',
        expiresAt: '2026-12-10T10:00:00Z',
      },
    })

    renderPage()
    expect(screen.getByText(/Signing link is invalid/i)).toBeInTheDocument()

    window.history.replaceState(
      null,
      '',
      '/sign-contract#token=hashchange_token_12345678901234567890',
    )
    fireEvent(window, new HashChangeEvent('hashchange'))

    expect(await screen.findByText(/Signing link expired/i)).toBeInTheDocument()
  })

  it('shows expired notice when the Edge Function reports an expired link', async () => {
    window.history.replaceState(null, '', '/sign-contract#token=expired_token_12345678901234567890')
    vi.spyOn(rentalsApi, 'previewContractSigning').mockResolvedValueOnce({
      state: 'expired',
      summary: {
        contractNumber: 'RNT-2026-00009',
        agencyName: 'Al Arabia Rent a Car',
        expiresAt: '2026-12-10T10:00:00Z',
      },
    })

    renderPage()

    expect(await screen.findByText(/Signing link expired/i)).toBeInTheDocument()
    expect(screen.getByText('RNT-2026-00009')).toBeInTheDocument()
    expect(screen.getByText('Al Arabia Rent a Car')).toBeInTheDocument()
  })

  it('shows agreement details, bilingual terms, draws signature, and submits confirmation', async () => {
    const token = 'valid_signing_token_12345678901234567890'
    window.history.replaceState(null, '', `/sign-contract#token=${token}`)

    vi.spyOn(rentalsApi, 'previewContractSigning').mockResolvedValueOnce({
      state: 'pending',
      agreement: {
        contractNumber: 'RNT-2026-00011',
        version: 1,
        expiresAt: '2026-12-22T10:00:00Z',
        bilingualArabicEnabled: true,
        locale: 'en',
        timeZone: 'Asia/Muscat',
        agency: {
          name: 'Al Arabia',
          legalName: 'Al Arabia LLC',
          nameAr: 'العربية لتأجير السيارات',
          commercialRegistrationNo: '1477503',
          phone: '97841100',
          email: 'desk@alarabia.example',
          addressLine: 'Ruwi, OM',
          addressAr: null,
          logoUrl: null,
        },
        renter: {
          displayName: 'Salim Al Harthi',
          nameAr: 'سالم الحارثي',
        },
        vehicle: {
          make: 'Nissan',
          model: 'Sunny',
          modelAr: 'نيسان صني',
          plate: '4111 B',
          color: 'White',
          colorAr: null,
          odometerOut: 12500,
          fuelOutPercent: 100,
        },
        rental: {
          startsAt: '2026-12-15T08:00:00Z',
          endsAt: '2026-12-18T08:00:00Z',
          pickupLocation: 'Muscat Airport',
          returnLocation: 'Muscat Airport',
          allowedKmTotal: 600,
          notes: null,
        },
        pricing: {
          currency: 'OMR',
          subtotalMinor: 30000,
          discountMinor: 0,
          taxMinor: 0,
          totalMinor: 30000,
          depositMinor: 50000,
          amountPaidMinor: 10000,
          balanceDueMinor: 20000,
          lineItems: [{ description: 'Daily hire × 3 days', quantity: 3, amountMinor: 30000 }],
        },
        terms: {
          fuelPolicy: 'Return full.',
          mileagePolicy: null,
          lateReturnPolicy: null,
          damagePolicy: null,
          depositPolicy: null,
          contractTerms: '1. Valid driving licence required.',
          contractTermsAr: null,
          accidentExcessMinor: 150000,
          footer: null,
        },
      },
    })

    const submitSpy = vi.spyOn(rentalsApi, 'submitRemoteContractSignature').mockResolvedValueOnce({
      signedAt: '2026-12-15T09:40:00Z',
      contractNumber: 'RNT-2026-00011',
      signerName: 'Salim Al Harthi',
    })

    const ctxStub = {
      setTransform: vi.fn(),
      beginPath: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      moveTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      drawImage: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      clearRect: vi.fn(),
      lineCap: 'round',
      lineJoin: 'round',
      lineWidth: 1,
      strokeStyle: '',
      fillStyle: '',
    }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      ctxStub as unknown as CanvasRenderingContext2D,
    )
    const pngBlob = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], {
      type: 'image/png',
    })
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb) => cb(pngBlob))

    renderPage()

    expect(await screen.findByText('Al Arabia LLC')).toBeInTheDocument()
    expect(screen.getByText('RNT-2026-00011 · v1')).toBeInTheDocument()
    expect(screen.getByText(/Nissan Sunny · 4111 B/)).toBeInTheDocument()

    // Draws signature on mobile canvas
    const canvas = screen.getByLabelText('Draw your signature')
    fireEvent.pointerDown(canvas, { pointerId: 1, button: 0, clientX: 15, clientY: 20 })
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 70, clientY: 60 })
    fireEvent.pointerUp(canvas, { pointerId: 1, clientX: 90, clientY: 50 })

    // Accepts terms and submits
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: /Sign & confirm agreement/i }))

    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledTimes(1)
    })
    const submittedCall = submitSpy.mock.calls[0]?.[0]
    expect(submittedCall?.token).toBe(token)
    expect(submittedCall?.signerName).toBe('Salim Al Harthi')
    expect(submittedCall?.acceptedTerms).toBe(true)
    expect(submittedCall?.signatureDataUrl).toMatch(/^data:image\/png;base64,/)

    expect(await screen.findByText('Agreement signed')).toBeInTheDocument()
  })
})
