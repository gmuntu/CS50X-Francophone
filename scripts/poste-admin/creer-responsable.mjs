// SavoirIA — crée ou met à jour le compte administrateur LOCAL du responsable informatique.
// Lancé par savoiria-responsable (root), sous le compte du site. Lit sur l'entrée standard, une par ligne :
// e-mail, nom, mot de passe, PIN. Écrit seulement « ID=… » et « PIN=<empreinte scrypt> » (jamais les secrets).
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { randomBytes, scryptSync } from 'node:crypto';

const lignes = (await new Promise((ok) => { let t = ''; process.stdin.on('data', (d) => (t += d)); process.stdin.on('end', () => ok(t)); })).split('\n');
const [email, nom, motDePasse, pin] = lignes.map((l) => l.replace(/\r$/, ''));
if (!email || !motDePasse || !/^\d{4,8}$/.test(pin ?? '')) { console.error('Données incomplètes.'); process.exit(1); }

const prisma = new PrismaClient();
const password = await bcrypt.hash(motDePasse, 12);
const adresse = email.trim().toLowerCase();
const avant = await prisma.user.findUnique({ where: { email: adresse }, select: { id: true, role: true } });
if (avant && avant.role === 'STUDENT') { console.error('Cette adresse est celle d’un élève : choisissez-en une autre.'); process.exit(1); }
const u = await prisma.user.upsert({
  where: { email: adresse },
  update: { password, role: 'ADMIN', status: 'ACTIVE', name: nom },
  create: { email: adresse, password, role: 'ADMIN', status: 'ACTIVE', name: nom, emailVerified: new Date() },
  select: { id: true },
});
await prisma.$disconnect();
const sel = randomBytes(16);
console.log(`ID=${u.id}`);
console.log(`PIN=scrypt$${sel.toString('base64')}$${scryptSync(pin, sel, 32).toString('base64')}`);
