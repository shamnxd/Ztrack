import { ChevronDown, Cpu, ExternalLink, PlugZap, ShieldCheck } from 'lucide-react'
import { useState } from 'react'

import { Badge, Button, Card, CardBody, CardHeader } from '@/components/ui'
import { cn } from '@/lib/utils/cn'

interface HardwareSuggestion {
  readonly id: string
  readonly name: string
  readonly category:
    'Plug & Play OBD-II' | 'Hidden Hardwired' | 'AIS-140 Certified' | 'Connected Fleet'
  readonly region: 'all' | 'IN' | 'global'
  readonly summary: string
  readonly compatibility: string
  readonly note: string
  readonly link?: string
}

const HARDWARE_CATALOG: readonly HardwareSuggestion[] = [
  {
    id: 'ais140-india',
    name: 'iTriangle TS101 / MapmyIndia / Atlanta AIS-140',
    category: 'AIS-140 Certified',
    region: 'IN',
    summary:
      'ARAI/ICAT-certified hardwired tracker with panic SOS button, backup battery, and dual eSIM for commercial / AITP tourist permit cabs.',
    compatibility: 'Works with LocoNav, Fleetx, Wheelseye, Wialon, Traccar',
    note: 'Legally required in India for yellow-board commercial rental vehicles (OBD units do not meet AIS-140).',
    link: 'https://www.itriangle.in/',
  },
  {
    id: 'teltonika-fmb020',
    name: 'Teltonika FMB020 / FMB003',
    category: 'Plug & Play OBD-II',
    region: 'all',
    summary:
      'Compact 2-second OBD-II port plug-in tracker with unplug tamper alert, true odometer/fuel reads, and harsh driving events.',
    compatibility: 'Works with Traccar, Flespi, Wialon, Navixy, GPSWOX',
    note: 'Best for self-drive cars where rapid installation and unplug alerts matter.',
    link: 'https://teltonika-gps.com/products/trackers/fast-easy',
  },
  {
    id: 'concox-ob22',
    name: 'Concox / Jimi VL502 (4G) or OB22',
    category: 'Plug & Play OBD-II',
    region: 'all',
    summary:
      'Budget-friendly plug-and-play OBD-II tracker with instant power-cut / unplug alarm and 4G LTE fallback.',
    compatibility: 'Works with Tracksolid Pro, Traccar, Flespi, GPSWOX, Wialon',
    note: 'Great low-cost option for expanding self-drive fleets.',
    link: 'https://www.jimiiot.com/products/vehicle-gps-tracker/',
  },
  {
    id: 'teltonika-fmc920',
    name: 'Teltonika FMC920 (4G LTE) / FMB920',
    category: 'Hidden Hardwired',
    region: 'all',
    summary:
      'Slim concealed hardwired 4G tracker installed behind the dashboard with internal backup battery and ignition detection.',
    compatibility: 'Works with Traccar, Flespi, Wialon, Navixy, GPSWOX',
    note: 'Recommended anti-theft setup when renters should not see or unplug the tracker.',
    link: 'https://teltonika-gps.com/products/trackers/basic/fmc920',
  },
  {
    id: 'concox-vl103',
    name: 'Jimi / Concox VL103 (4G) or GT06N',
    category: 'Hidden Hardwired',
    region: 'all',
    summary:
      'Water-resistant IP66 compact tracker ideal for motorcycles, scooters, compact cars, and mixed fleets.',
    compatibility: 'Works with Tracksolid Pro, Traccar, Flespi, GPSWOX, LocoNav',
    note: 'Supports 9–90V wide voltage across bikes and passenger vehicles.',
    link: 'https://www.jimiiot.com/products/vl103-4g-gps-tracker/',
  },
  {
    id: 'geotab-onestep',
    name: 'Geotab GO9 / Samsara VG / OneStepGPS OBD',
    category: 'Connected Fleet',
    region: 'global',
    summary:
      'All-in-one hardware + SIM + cloud portal bundles with automatic vehicle diagnostics for North America and Europe.',
    compatibility: 'Direct integration with Geotab, Samsara, or OneStepGPS',
    note: 'Zero SIM setup required — choose your matching provider when connecting.',
    link: 'https://www.geotab.com/',
  },
]

export function HardwareRecommendations({ countryCode }: { countryCode?: string | null }) {
  const [expanded, setExpanded] = useState(false)
  const isIndia = countryCode === 'IN'
  const sorted = [...HARDWARE_CATALOG].sort((a, b) => {
    if (isIndia) {
      if (a.region === 'IN' && b.region !== 'IN') return -1
      if (b.region === 'IN' && a.region !== 'IN') return 1
    }
    return 0
  })

  return (
    <Card>
      <CardHeader
        title="Recommended hardware"
        description={
          isIndia
            ? 'Compatible trackers and India AIS-140 compliance options that work seamlessly with Ztrack providers.'
            : 'Verified plug-and-play and hidden hardwired trackers compatible with Ztrack tracking providers.'
        }
        actions={
          <Button
            variant="secondary"
            size="sm"
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
            trailingIcon={
              <ChevronDown
                className={cn('size-4 transition-transform', expanded && 'rotate-180')}
                aria-hidden="true"
              />
            }
          >
            {expanded ? 'Hide models' : `View ${sorted.length} models`}
          </Button>
        }
      />
      {expanded ? (
        <CardBody className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {sorted.map((item) => (
              <div
                key={item.id}
                className="border-line bg-surface-muted/40 flex flex-col justify-between rounded-lg border p-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <Badge
                      tone={
                        item.category === 'AIS-140 Certified'
                          ? 'caution'
                          : item.category === 'Plug & Play OBD-II'
                            ? 'info'
                            : 'neutral'
                      }
                    >
                      {item.category}
                    </Badge>
                    {item.category === 'Plug & Play OBD-II' ? (
                      <PlugZap className="text-ink-subtle size-3.5 shrink-0" aria-hidden="true" />
                    ) : item.category === 'AIS-140 Certified' ? (
                      <ShieldCheck
                        className="text-ink-subtle size-3.5 shrink-0"
                        aria-hidden="true"
                      />
                    ) : (
                      <Cpu className="text-ink-subtle size-3.5 shrink-0" aria-hidden="true" />
                    )}
                  </div>

                  <h3 className="text-ink mt-2.5 text-[0.875rem] font-semibold">{item.name}</h3>
                  <p className="text-ink-muted mt-1.5 text-xs leading-5">{item.summary}</p>
                </div>

                <div className="border-line mt-3 space-y-1.5 border-t pt-2.5 text-xs">
                  <p className="text-ink font-medium">{item.compatibility}</p>
                  <p className="text-ink-subtle">{item.note}</p>
                  {item.link ? (
                    <a
                      href={item.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-brand-700 inline-flex min-h-11 items-center gap-1.5 font-medium hover:underline sm:min-h-0 sm:pt-0.5"
                    >
                      <span>Product specs</span>
                      <ExternalLink className="size-3.5" aria-hidden="true" />
                    </a>
                  ) : null}
                </div>
              </div>
            ))}
          </div>

          <p className="text-ink-subtle text-[0.75rem]">
            Tip: Always pick <strong>4G LTE</strong> hardware with{' '}
            <strong>Unplug / Power-cut Alerts</strong> enabled in your tracking portal. Ztrack never
            sells hardware directly or marks up SIM plans.
          </p>
        </CardBody>
      ) : null}
    </Card>
  )
}
