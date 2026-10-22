import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ApiService, HealthResponse } from '../../core/services/api.service';

@Component({
  selector: 'app-home',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './home.component.html',
  styleUrl: './home.component.css'
})
export class HomeComponent implements OnInit {
  private apiService = inject(ApiService);
  healthData: HealthResponse | null = null;
  serverStatus: 'checking' | 'online' | 'offline' = 'checking';
  errorMessage = '';

  ngOnInit(): void {
    this.checkServerHealth();
  }

  checkServerHealth(): void {
    this.serverStatus = 'checking';
    this.apiService.getHealth().subscribe({
      next: (data) => {
        this.healthData = data;
        this.serverStatus = 'online';
      },
      error: (err) => {
        this.serverStatus = 'offline';
        this.errorMessage = err.message || 'Unable to connect to Express backend';
      }
    });
  }
}
