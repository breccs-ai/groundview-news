import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { isAdminServerSession } from '@/lib/admin-server';

async function isAdmin(): Promise<boolean> {
  return isAdminServerSession();
}

function getServiceSupabase() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
}

export async function GET() {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const supabase = getServiceSupabase();
  const { data, error } = await supabase
    .from('profiles')
    .select(
      'id, email, full_name, pen_name, bio, expertise, phone, country, how_heard_about, created_at'
    )
    .eq('role', 'journalist')
    .eq('subscription_status', 'pending_approval')
    .order('created_at', { ascending: true });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  // Who (if anyone) the application is currently assigned to. The admin can decide regardless: the decision route
  // does not look at assignments, and it closes the open one.
  const rows = (data ?? []) as Array<{ id: string }>;
  const assignedTo = new Map<string, { name: string; due_at: string }>();
  if (rows.length > 0) {
    const { data: open } = await supabase
      .from('journalist_approval_assignments')
      .select('application_journalist_id, approver_journalist_id, due_at')
      .eq('status', 'assigned')
      .in('application_journalist_id', rows.map((r) => r.id));
    const approverIds = Array.from(new Set((open ?? []).map((o) => String((o as { approver_journalist_id: string }).approver_journalist_id)).filter(Boolean)));
    const names = new Map<string, string>();
    if (approverIds.length > 0) {
      const { data: people } = await supabase.from('profiles').select('id, full_name, pen_name').in('id', approverIds);
      for (const p of (people ?? []) as Array<{ id: string; full_name: string | null; pen_name: string | null }>) {
        names.set(p.id, p.pen_name || p.full_name || 'a lead editor');
      }
    }
    for (const o of (open ?? []) as Array<{ application_journalist_id: string; approver_journalist_id: string; due_at: string }>) {
      assignedTo.set(o.application_journalist_id, { name: names.get(o.approver_journalist_id) || 'a lead editor', due_at: o.due_at });
    }
  }

  return NextResponse.json({
    rows: rows.map((r) => ({ ...r, assigned_to: assignedTo.get(r.id) ?? null })),
  });
}

