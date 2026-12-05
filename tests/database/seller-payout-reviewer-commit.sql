-- Use a disposable database with a verified synthetic reviewer session, a funded
-- seller, and a pending synthetic request. The harness supplies the request UUID
-- and reviewer claims. COMMIT must run as the same role as the web request.
begin;
set local role docked_app;
select private.decide_withdrawal_request(:'request'::uuid, 'approved');
commit;
