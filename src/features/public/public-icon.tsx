import type { SVGProps } from 'react'
import {
  BarChart3,
  Building2,
  CheckCircle2,
  Dumbbell,
  Home,
  Layers,
  Package,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Stethoscope,
  Truck,
  Workflow,
} from 'lucide-react'

export interface PublicIconProps extends Omit<SVGProps<SVGSVGElement>, 'name'> {
  name?: string | null
}

export function PublicIcon({ name, ...props }: PublicIconProps) {
  switch (name) {
    case 'Truck':
      return <Truck {...props} />
    case 'Package':
      return <Package {...props} />
    case 'ShieldCheck':
      return <ShieldCheck {...props} />
    case 'Sparkles':
      return <Sparkles {...props} />
    case 'Workflow':
      return <Workflow {...props} />
    case 'Building2':
      return <Building2 {...props} />
    case 'Stethoscope':
      return <Stethoscope {...props} />
    case 'Dumbbell':
      return <Dumbbell {...props} />
    case 'Home':
      return <Home {...props} />
    case 'ShoppingCart':
      return <ShoppingCart {...props} />
    case 'BarChart3':
      return <BarChart3 {...props} />
    case 'CheckCircle2':
      return <CheckCircle2 {...props} />
    case 'Layers':
    default:
      return <Layers {...props} />
  }
}
