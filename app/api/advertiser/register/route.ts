import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { notifyOps } from '@/lib/ops-notifications';
import { escapeHtml } from '@/lib/email-branding';

function getServiceSupabase() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const { full_name } = body as { full_name?: unknown };

    // The account id and address come from the sign-in token, never from the request body. Before this check, anyone
    // who knew a person's id and email could add the advertiser role to that person's profile or create one in their name.
    const supabase = getServiceSupabase();
    const authHeader = req.headers.get('authorization') || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      return NextResponse.json({ error: 'Please sign in to continue.' }, { status: 401 });
    }
    const { data: tokenData, error: tokenErr } = await supabase.auth.getUser(token);
    const authUser = tokenData?.user;
    if (tokenErr || !authUser) {
      return NextResponse.json({ error: 'Your sign-in expired. Please sign in again.' }, { status: 401 });
    }
    const verifiedEmail = String(authUser.email || '').trim().toLowerCase();
    if (!verifiedEmail || !authUser.email_confirmed_at) {
      return NextResponse.json({ error: 'Please confirm your email address first, then sign in to continue.' }, { status: 403 });
    }
    const id = authUser.id;
    const emailNorm = verifiedEmail;
    const fullNameTrimmed = typeof full_name === 'string' ? full_name.trim() : '';

    const { data: existing } = await supabase
      .from('profiles')
      .select('id, roles, role')
      .eq('email', emailNorm)
      .maybeSingle();

    const existingRow = existing as {
      id: string;
      roles?: string[] | null;
      role?: string | null;
    } | null;

    if (existingRow) {
      if (existingRow.id !== id) {
        return NextResponse.json(
          { error: 'This email is linked to another sign-in identity. Try signing in with that account.' },
          { status: 403 }
        );
      }

      const { error: rpcErr } = await supabase.rpc('append_profile_advertiser_role', {
        p_id: id,
      });

      if (rpcErr) {
        const rolesArr = [...(existingRow.roles || []).map(String)];
        if (!rolesArr.includes('advertiser')) {
          rolesArr.push('advertiser');
        }
        const fb: Record<string, unknown> = { roles: rolesArr };
        if (fullNameTrimmed) fb.full_name = fullNameTrimmed;
        const { error: upErr } = await supabase.from('profiles').update(fb).eq('id', id);
        if (upErr) {
          return NextResponse.json({ error: upErr.message }, { status: 400 });
        }
      } else if (fullNameTrimmed) {
        const { error: nameErr } = await supabase
          .from('profiles')
          .update({ full_name: fullNameTrimmed })
          .eq('id', id);
        if (nameErr) {
          return NextResponse.json({ error: nameErr.message }, { status: 400 });
        }
      }

      return NextResponse.json({
        existing: true,
        message: 'Advertiser role added to your existing account',
      });
    }

    /** New profile tied to freshly created Auth user. */
    const { error } = await supabase.from('profiles').insert({
      id,
      email: emailNorm,
      full_name: fullNameTrimmed,
      role: 'advertiser',
      roles: ['advertiser'],
    });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    await notifyOps(
      `New advertiser account: ${fullNameTrimmed || emailNorm}`,
      `<p>A new advertiser account was created.</p>
<p><strong>Name:</strong> ${escapeHtml(fullNameTrimmed || 'Not provided')}<br/>
<strong>Email:</strong> ${escapeHtml(emailNorm)}</p>`
    );

    return NextResponse.json({ success: true, existing: false });
  } catch (err) {
    return NextResponse.json({ error: 'Server error.' }, { status: 500 });
  }
}
