import { deleteRoute } from '@/lib/api'
import { deleteRecording } from '@/lib/deletion'

export const DELETE = deleteRoute(deleteRecording, 'Deleted a recording')
