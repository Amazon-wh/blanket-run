import { Box, House, Truck, UserRound } from 'lucide-react';

export const mapLayers = {
  centre: { label: 'Collection centres', tone: 'var(--sky)', icon: Box },
  shelter: { label: 'Shelters', tone: 'var(--clay)', icon: House },
  volunteer: { label: 'Volunteers', tone: 'var(--mint)', icon: UserRound },
  delivery: { label: 'Deliveries', tone: 'var(--accent)', icon: Truck },
} as const;
