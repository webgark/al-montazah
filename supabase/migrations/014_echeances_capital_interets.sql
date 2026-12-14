-- Chaque échéance automatique crée 2 dépenses « Crédit immobilier » :
--   « Remboursement du capital » et « Intérêts, TVA et assurance (banque) » (colonne transaction_interets_id).
-- Données : pour les échéances 1 à 73 déjà payées, une dépense « Intérêts, TVA et assurance (banque) » de 44 754 DH
-- par crédit (Hicham, Nassim) + une entrée du même montant (« Remboursements passés du crédit »), datées du 26/11/2026,
-- pour que les intérêts apparaissent sans changer les soldes.
alter table public.credit_echeances add column if not exists transaction_interets_id bigint references public.transactions(id) on delete set null;
