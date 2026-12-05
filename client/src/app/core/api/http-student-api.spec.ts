import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { HttpStudentApi } from './http-student-api';
import { STUDENT_ENDPOINTS } from './student-endpoints';

describe('HttpStudentApi', () => {
  let api: HttpStudentApi;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), HttpStudentApi],
    });
    api = TestBed.inject(HttpStudentApi);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('updates course material completion for the student enrollment', () => {
    api.updateProgress('enrollment-1', 'material-1', true).subscribe();

    const request = http.expectOne(STUDENT_ENDPOINTS.enrollmentProgress('enrollment-1'));
    expect(request.request.method).toBe('PATCH');
    expect(request.request.body).toEqual({ materialId: 'material-1', completed: true });
    request.flush({ materialId: 'material-1', completed: true, progressPct: 100 });
  });

  it('submits uploaded assignment file ids with the academic integrity confirmation', () => {
    api.submitAssignment('assignment-1', ['upload-1', 'upload-2'], 'My work').subscribe();

    const request = http.expectOne(STUDENT_ENDPOINTS.submitAssignment('assignment-1'));
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({
      fileIds: ['upload-1', 'upload-2'],
      comment: 'My work',
      confirmOwnWork: true,
    });
    request.flush({ submission: { id: 'submission-1' } });
  });
});
