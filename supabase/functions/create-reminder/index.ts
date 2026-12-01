// supabase/functions/create-reminder/index.ts
import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { getCorsHeaders, verifyUserAndRole } from "../_shared/security.ts"

interface CreateReminderRequest {
  userId?: string
  opportunityId: string
  reminderTypes?: (string | number)[]
}

serve(async (req) => {
  const corsHeaders = getCorsHeaders(req)

  // Manejar CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  if (req.method !== 'POST') {
    return new Response(
      JSON.stringify({ success: false, error: 'Método no permitido' }),
      {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 405,
      }
    )
  }

  try {
    // Autenticar al usuario solicitante
    const auth = await verifyUserAndRole(req)
    if (!auth.ok) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error }),
        {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          status: auth.status,
        }
      )
    }

    const supabaseClient = auth.supabaseAdmin

    // Parsear el body de la request
    const {
      userId: bodyUserId,
      opportunityId,
      reminderTypes = ['7', '3', '1'],
    }: CreateReminderRequest = await req.json()

    // Derivar userId del token verificado; rechazar intentos de suplantación
    const userId = auth.user.id
    if (bodyUserId && bodyUserId !== userId) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'No tienes permiso para crear recordatorios para otro usuario',
        }),
        {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          status: 403,
        }
      )
    }

    // Validaciones básicas
    if (!opportunityId || typeof opportunityId !== 'string') {
      return new Response(
        JSON.stringify({ success: false, error: 'opportunityId es requerido' }),
        {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          status: 400,
        }
      )
    }

    // Validar reminderTypes: array no vacío (máx. 5) de enteros positivos entre 1 y 30
    if (
      !Array.isArray(reminderTypes) ||
      reminderTypes.length === 0 ||
      reminderTypes.length > 5
    ) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'reminderTypes debe ser una lista de entre 1 y 5 valores válidos',
        }),
        {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          status: 400,
        }
      )
    }

    const normalizedDays: number[] = []
    for (const rawDay of reminderTypes) {
      const strVal = String(rawDay).trim()
      if (!/^\d+$/.test(strVal)) {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'Cada valor en reminderTypes debe ser un número entero entre 1 y 30',
          }),
          {
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
            status: 400,
          }
        )
      }
      const parsed = Number.parseInt(strVal, 10)
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 30) {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'Cada valor en reminderTypes debe ser un número entero entre 1 y 30',
          }),
          {
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
            status: 400,
          }
        )
      }
      if (!normalizedDays.includes(parsed)) {
        normalizedDays.push(parsed)
      }
    }

    console.log(`Creando recordatorios para usuario ${userId}, oportunidad ${opportunityId}`)

    // Verificar que la oportunidad existe
    const { data: opportunity, error: oppError } = await supabaseClient
      .from('opportunities')
      .select('*')
      .eq('id', opportunityId)
      .single()

    if (oppError) {
      console.error('Error obteniendo oportunidad:', oppError)
      throw new Error('Oportunidad no encontrada')
    }

    if (!opportunity) {
      throw new Error('Oportunidad no encontrada')
    }

    console.log(`Oportunidad encontrada: ${opportunity.title}`)

    // Verificar si ya existen recordatorios para esta combinación
    const { data: existingReminders } = await supabaseClient
      .from('reminders')
      .select('id, reminder_type')
      .eq('user_id', userId)
      .eq('opportunity_id', opportunityId)

    if (existingReminders && existingReminders.length > 0) {
      return new Response(
        JSON.stringify({ 
          success: false, 
          message: 'Ya tienes recordatorios configurados para esta oportunidad',
          existingReminders: existingReminders
        }),
        {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          status: 400,
        }
      )
    }

    // Crear recordatorios basados en la fecha límite
    const deadline = new Date(opportunity.deadline)
    const now = new Date()

    console.log(`Fecha límite: ${deadline.toISOString()}`)
    console.log(`Fecha actual: ${now.toISOString()}`)

    const reminders = normalizedDays.map(days => {
      const reminderDate = new Date(deadline)
      reminderDate.setDate(deadline.getDate() - days)
      reminderDate.setHours(9, 0, 0, 0) // Enviar a las 9 AM
      
      return {
        user_id: userId,
        opportunity_id: opportunityId,
        reminder_date: reminderDate.toISOString(),
        reminder_type: `${days}_days`,
        status: 'pending'
      }
    }).filter(reminder => {
      const reminderDate = new Date(reminder.reminder_date)
      return reminderDate > now // Solo recordatorios futuros
    })

    console.log(`Recordatorios a crear: ${reminders.length}`)

    if (reminders.length === 0) {
      return new Response(
        JSON.stringify({ 
          success: false, 
          message: 'No se pueden crear recordatorios para fechas pasadas. La oportunidad puede haber vencido.' 
        }),
        {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          status: 400,
        }
      )
    }

    // Insertar recordatorios en la base de datos
    const { data, error } = await supabaseClient
      .from('reminders')
      .insert(reminders)
      .select()

    if (error) {
      console.error('Error insertando recordatorios:', error)
      throw new Error(`Error creando recordatorios: ${error.message}`)
    }

    console.log(`${data.length} recordatorios creados exitosamente`)

    return new Response(
      JSON.stringify({ 
        success: true, 
        message: `${data.length} recordatorios configurados exitosamente`,
        reminders: data.map(r => ({
          id: r.id,
          reminderDate: r.reminder_date,
          reminderType: r.reminder_type
        }))
      }),
      {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 200,
      }
    )

  } catch (error) {
    console.error('Error en create-reminder:', error)
    
    return new Response(
      JSON.stringify({ 
        success: false, 
        error: error.message || 'Error interno del servidor' 
      }),
      {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 500,
      }
    )
  }
})