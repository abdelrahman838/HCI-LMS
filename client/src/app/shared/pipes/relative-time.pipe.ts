import { Pipe, PipeTransform } from '@angular/core';
import { lastActive, relativeTime } from '../../core/utils/format';

/** Formats ISO timestamps into relative labels ("Just now", "2 h ago", "Today"). */
@Pipe({
  name: 'relativeTime',
  standalone: true,
})
export class RelativeTimePipe implements PipeTransform {
  transform(iso: string | null | undefined, mode: 'relative' | 'active' = 'relative'): string {
    return mode === 'active' ? lastActive(iso) : relativeTime(iso);
  }
}
