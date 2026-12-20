"""Find cabin setpoint and steering-wheel speech fields during a local MGU build."""
import json
import re


def configure(spec, path):
    config = spec.setdefault('config', {})
    result = config['comfort'] = {'catalog': False, 'watch': [], 'controls': []}
    try:
        with open(path, encoding='utf8') as stream:
            catalog = json.load(stream)
    except (OSError, ValueError):
        return
    if not isinstance(catalog, dict) or not isinstance(catalog.get('interfaces'), dict):
        return
    result['catalog'] = True
    for iface, item in catalog['interfaces'].items():
        if not isinstance(item, dict) or not re.fullmatch(r'[A-Za-z0-9_.]+', iface):
            continue
        wheel = re.search(r'steeringwheel|multifunctionwheel|frontccu', iface, re.I)
        climate = re.search(r'climate|aircondition|hvac|ihka', iface, re.I)
        if not (wheel or climate):
            continue
        ids = catalog.get('instanceIDs')
        if isinstance(ids, dict) and (not isinstance(ids.get(iface), dict) or '1' not in ids[iface]):
            continue
        def match(name):
            if not isinstance(name, str) or not re.fullmatch(r'[a-zA-Z0-9_]+', name):
                return False
            if wheel:
                return re.search(r'voice|speech|pushtotalk|ptt|microphone|sprach', name, re.I)
            return re.search('temp|sollwert', name, re.I) and not re.search(
                'coolant|evaporator|outside|outdoor|exterior|battery|engine|seat|rear|ambient', name, re.I)
        fields = item.get('fields')
        for name, field in (fields.items() if isinstance(fields, dict) else []):
            if not match(name) or not isinstance(field, dict):
                continue
            if climate and field.get('setter') and len(result['controls']) < 8:
                result['controls'].append([iface, name, 'setter'])
            if not field.get('notifier') or len(result['watch']) >= 16:
                continue
            access = 'rs' if field.get('getter') else 's'
            permissions = spec['signals'].setdefault(iface, {'_optional': 'Test glosu i temperatury'})
            permissions.setdefault(name, access)
            result['watch'].append([iface, name, 'MIC' if wheel else 'TEMP'])
        methods = item.get('methods', {})
        if isinstance(methods, list):
            methods = [m.get('name') for m in methods if isinstance(m, dict)]
        if climate and isinstance(methods, (list, dict)):
            for name in methods:
                if match(name) and re.search('set|request|adjust|change', name, re.I) and len(result['controls']) < 8:
                    result['controls'].append([iface, name, 'method'])
