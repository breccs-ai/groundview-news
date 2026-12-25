const characters = ['Santa', 'Elf', 'Reindeer', 'Snowman', 'Mrs Claus', 'Gingerbread', 'Penguin', 'Teddy', 'Polar bear', 'Sleigh'] as const;
type Character = typeof characters[number];

export function chooseCharacter(): Character {
  const key = 'gvn:christmas-2026';
  let previous: string | null = null;
  try { previous = sessionStorage.getItem(key); } catch { /* Storage is optional. */ }
  const options = characters.filter(name => name !== previous);
  const choice = options[Math.floor(Math.random() * options.length)];
  try { sessionStorage.setItem(key, choice); } catch { /* Private browsing. */ }
  return choice;
}

const red = '#ed424c';
const cream = '#fff6db';
const gold = '#ffcc51';
const green = '#13aa80';
const ink = '#18243c';

function Cap({ elf }: { elf: boolean }) {
  return <>
    <path d="M17 41Q20 5 54 8Q80 8 89 32L70 24L79 42Z" fill={elf ? green : red}/>
    <path d="M26 30Q31 14 51 13Q37 18 36 29" fill="white" opacity=".27"/>
    <path d="M18 40Q47 31 79 40" fill="none" stroke={elf ? red : cream} strokeWidth="12" strokeLinecap="round"/>
    <circle cx="89" cy="31" r="8" fill={elf ? gold : cream}/>
  </>;
}

function Portrait({ name }: { name: Character }) {
  const santa = name === 'Santa';
  const mrs = name === 'Mrs Claus';
  const elf = name === 'Elf';
  const deer = name === 'Reindeer';
  const bear = name === 'Teddy' || name === 'Polar bear';
  const penguin = name === 'Penguin';
  const cookie = name === 'Gingerbread';
  const coat = elf || cookie ? green : red;
  const face = santa || mrs || elf ? '#ffc095' : deer || name === 'Teddy' ? '#ce8650' : cookie ? '#c57539' : cream;
  return <>
    <path d="M11 99Q14 71 50 71T89 99" fill={coat}/>
    {bear && [21,79].map(x => <g key={x}><circle cx={x} cy="30" r="15" fill={face}/><circle cx={x} cy="30" r="8" fill="#ed967a"/></g>)}
    {mrs && <circle cx="50" cy="20" r="17" fill={cream}/>}
    {(elf || deer) && <path d="M28 52Q14 38 3 39Q6 63 28 62M72 52Q86 38 97 39Q94 63 72 62" fill={face}/>}
    {deer && <path d="M36 34Q14 25 20 7M22 22L8 16M64 34Q86 25 80 7M78 22L92 16" stroke="#f4ba73" strokeWidth="7" strokeLinecap="round" fill="none"/>}
    {(santa || mrs || penguin) && <circle cx="50" cy="54" r="39" fill={penguin ? '#45536b' : cream}/>}
    <ellipse cx="50" cy="54" rx={santa || mrs ? 29 : 33} ry={santa ? 24 : 32} fill={face}/>
    {penguin && <path d="M20 53Q25 23 50 45Q75 23 80 53L76 30H24Z" fill="#45536b"/>}
    {cookie && <circle cx="50" cy="54" r="30" fill="none" stroke={cream} strokeWidth="3" strokeDasharray="4 4"/>}
    {mrs && <path d="M19 48Q24 14 56 24Q82 22 82 48Q61 45 52 33Q40 48 19 48" fill={cream}/>}
    {(mrs || deer || bear) && <path d="M50 28L35 17V34L50 28L65 34V17Z" fill={red}/>}
    {(santa || elf || penguin) && <Cap elf={elf}/>}
    {name === 'Snowman' && <>
      <path d="M30 35L27 7H73L70 35Z" fill="#425271"/>
      <path d="M29 27H71" stroke={red} strokeWidth="8"/>
      <path d="M17 34H83" stroke="#627492" strokeLinecap="round" strokeWidth="7"/>
    </>}
    {[36,64].map(x => <g key={x}>
      <ellipse cx={x} cy="53" rx="3.6" ry="5" fill={ink}/>
      <circle cx={x+1} cy="51" r="1.3" fill="white"/>
      <ellipse cx={x < 50 ? 29 : 71} cy="62" rx="5" ry="3" fill="#fa7672" opacity=".8"/>
      {mrs && <circle cx={x} cy="54" r="10" stroke="#864739" strokeWidth="2.5" fill="none"/>}
    </g>)}
    {mrs && <path d="M46 54H54" stroke="#864739" strokeWidth="3"/>}
    {(bear || deer) && <ellipse cx="50" cy="68" rx="17" ry="13" fill="#ffe2b7"/>}
    <path d="M42 70Q50 79 58 70" stroke={cookie ? cream : ink} strokeWidth="3" strokeLinecap="round" fill="none"/>
    {santa && <path d="M50 62Q41 55 27 70Q43 75 50 66Q57 75 73 70Q59 55 50 62" fill="white"/>}
    {name === 'Snowman' || penguin
      ? <path d={penguin ? 'M40 61L50 70L60 61Q50 55 40 61' : 'M45 58L70 62L45 66Z'} fill="#ff951d"/>
      : !cookie && <ellipse cx="50" cy="62" rx={deer ? 10 : 6} ry={deer ? 8 : 5} fill={bear ? ink : deer ? red : '#f48565'}/>}
    {!santa && <path d="M27 83Q50 92 73 83" stroke={coat} strokeWidth="11" strokeLinecap="round" fill="none"/>}
    {[19,81].map(x => <g key={x}><circle cx={x} cy="89" r="10" fill={cream}/><circle cx={x} cy="86" r="9" fill={coat === red ? green : red}/></g>)}
  </>;
}

export default function ChristmasCharacter({ name }: { name: Character }) {
  return <svg viewBox="0 0 100 100" width="100%" data-character={name}>
    {name === 'Sleigh' ? <>
      <g transform="translate(15 0) scale(.71)"><Portrait name="Santa"/></g>
      <path d="M8 54Q46 69 94 49L79 80H27Z" fill={red} stroke={gold} strokeWidth="4"/>
      <path d="M32 80V91M72 80V91M12 91H83Q96 91 95 78" fill="none" stroke={gold} strokeWidth="5" strokeLinecap="round"/>
    </> : <Portrait name={name}/>}
  </svg>;
}
