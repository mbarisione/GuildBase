"""Decode data-only Norgannon literal tables and packed rows; never execute Lua."""
import re
from reference_lua import Reader,string,values
ROW=re.compile(r'R\((\d+),("(?:\\.|[^"\\])*"|nil)(?:,\[(=*)\[(.*?)\]\3\])?\)',re.S)
def table(source,name):
 m=re.search(r'NorgannonDB\.'+re.escape(name)+r'\s*=\s*',source)
 if not m:raise ValueError('Missing source table '+name)
 return Reader(source[m.end():]).value()
def packed(source):
 rows={}
 for match in ROW.finditer(source):
  ident=int(match[1]);value=Reader('{'+(match[4] or '')+'}').value();value['name']=None if match[2]=='nil' else string(match[2]);rows[ident]=value
 if not rows or len(rows)!=len(set(re.findall(r'R\((\d+),',source))):raise ValueError('Unsupported or incomplete packed records')
 return rows
