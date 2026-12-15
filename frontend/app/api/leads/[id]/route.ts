import { deleteRoute } from '@/lib/api'
import { deleteLead } from '@/lib/deletion'

export const DELETE = deleteRoute(deleteLead, 'Deleted a lead with their calls')
